import { seeOther } from "@/lib/redirect";
import { supabaseAdmin } from "@/lib/supabase";
import { getSession, hashPassword } from "@/lib/auth";
import { createNombreUser, isNombreUserId, updateNombreUser } from "@/lib/nombres-users";

export const runtime = "nodejs";

// Crear usuario (form POST desde /admin/usuarios). Protegido por middleware y sesión (solo admin).
export async function POST(req: Request) {
  if ((await getSession())?.role !== "admin") return new Response("Solo el administrador", { status: 403 });
  const form = await req.formData().catch(() => null); // un POST sin formulario no debe romper con error en la consola
  if (!form) return seeOther("/admin/usuarios?error=Solicitud+inválida");
  const action = String(form.get("action") ?? "create");
  const back = (q: string) => seeOther(`/admin/usuarios?${q}`);
  const sb = supabaseAdmin();

  if (action === "toggle") {
    const id = String(form.get("id"));
    const active = form.get("active") === "true";
    if (isNombreUserId(id)) {
      await updateNombreUser(id, { is_active: !active });
    } else {
      await sb.from("app_users").update({ is_active: !active }).eq("id", id);
    }
    return back("ok=1");
  }

  if (action === "reset") {
    const id = String(form.get("id"));
    const password = String(form.get("password") ?? "");
    if (password.length < 8) return back("error=La+contraseña+debe+tener+al+menos+8+caracteres");
    if (isNombreUserId(id)) {
      await updateNombreUser(id, { password_hash: hashPassword(password) });
    } else {
      await sb.from("app_users").update({ password_hash: hashPassword(password) }).eq("id", id);
    }
    return back("ok=1");
  }

  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const full_name = String(form.get("full_name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const rawRole = String(form.get("role") ?? "");
  const role = rawRole === "admin" ? "admin" : rawRole === "tv" ? "tv" : rawRole === "nombres" ? "nombres" : rawRole === "ruleta" ? "ruleta" : "operator";
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || username === "admin") return back("error=Usuario+inválido");
  if (full_name.length < 3) return back("error=Nombre+requerido");
  if (password.length < 8) return back("error=La+contraseña+debe+tener+al+menos+8+caracteres");

  if (role === "nombres" || role === "ruleta") {
    const { data: existing } = await sb.from("app_users").select("id").eq("username", username).maybeSingle();
    if (existing) return back("error=Ese+usuario+ya+existe");
    try {
      await createNombreUser({ username, full_name, password_hash: hashPassword(password), role });
      return back("ok=1");
    } catch (e) {
      return back(`error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo crear")}`);
    }
  }

  const { error } = await sb.from("app_users").insert({ username, full_name, role, password_hash: hashPassword(password) });
  if (error) {
    // La base todavía no conoce el rol "tv": hay que ejecutar supabase/schema.sql actualizado (o solo su bloque de roles).
    const msg = error.code === "23505" ? "Ese usuario ya existe"
      : error.code === "23514" && role === "tv" ? "La base aún no acepta el rol Pantalla (TV): ejecuta supabase/schema.sql actualizado en el SQL Editor de Supabase"
      : "No se pudo crear";
    return back(`error=${encodeURIComponent(msg)}`);
  }
  return back("ok=1");
}
