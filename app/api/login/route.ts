import { seeOther } from "@/lib/redirect";
import { timingSafeEqual, createHash } from "node:crypto";
import { SESSION_COOKIE, createSessionToken, sessionMaxAge, homeFor, type Session } from "@/lib/session";
import { verifyPassword } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { adminPassword } from "@/lib/env";
import { isNetErr } from "@/lib/local-cache";
import { cachedUser, syncUsers } from "@/lib/user-cache";
import { findNombreUserByUsername } from "@/lib/nombres-users";

export const runtime = "nodejs";

const sha = (v: string) => createHash("sha256").update(v).digest();

// Solo rutas de esta app. Los navegadores leen "/\otro.com" como "//otro.com" y quitan tabs y saltos de línea,
// así que "/\t/otro.com" también sacaría al usuario a otro sitio después de iniciar sesión.
const isLocalPath = (p: string) => p.startsWith("/") && !/^\/[\/\\]/.test(p) && !/[\\\x00-\x1f\x7f]/.test(p);

export async function POST(req: Request) {
  // Un POST que no viene del formulario (otro programa, una extensión, un escáner de la red) no trae un formulario:
  // antes eso lanzaba "Content-Type was not one of multipart/form-data..." en la consola. Ahora vuelve al login.
  const form = await req.formData().catch(() => null);
  if (!form) return seeOther("/login?error=1");
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "");
  const fail = () => seeOther(`/login?error=1&next=${encodeURIComponent(next)}`);

  let user: Omit<Session, "exp"> | null = null;

  // Cuenta maestra "admin" definida por variable de entorno (sirve para el primer acceso y para crear operadores).
  const envPass = adminPassword();
  if (username === "admin" && envPass && timingSafeEqual(sha(password), sha(envPass))) {
    user = { uid: "env-admin", name: "Administrador", role: "admin" };
  } else if (username !== "admin") {
    try {
      const { data, error } = await supabaseAdmin().from("app_users")
        .select("id, full_name, role, password_hash, is_active").eq("username", username).maybeSingle();
      if (error) throw error;
      if (data?.is_active && verifyPassword(password, data.password_hash)) {
        user = { uid: data.id, name: data.full_name, role: data.role };
        void syncUsers().catch(() => {}); // deja al día la copia local para entrar sin internet
      } else if (!data) {
        const nu = await findNombreUserByUsername(username).catch(() => null);
        if (nu?.is_active && verifyPassword(password, nu.password_hash)) {
          user = { uid: nu.id, name: nu.full_name, role: "nombres" };
        }
      }
    } catch (e) {
      // Sin internet (laptop): se valida contra la copia local de usuarios, con la misma contraseña cifrada.
      if (isNetErr(e)) {
        const c = await cachedUser(username);
        if (!c) return seeOther(`/login?error=offline&next=${encodeURIComponent(next)}`);
        if (c.is_active && verifyPassword(password, c.password_hash)) user = { uid: c.id, name: c.full_name, role: c.role };
      } else {
        console.error("login", e);
        return seeOther(`/login?error=config&next=${encodeURIComponent(next)}`);
      }
    }
  }
  if (!user) return fail();

  const fallback = homeFor(user.role);
  const safeNext = isLocalPath(next) ? next : fallback;
  const res = seeOther(safeNext);
  res.cookies.set(SESSION_COOKIE, await createSessionToken(user), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: sessionMaxAge,
  });
  return res;
}
