import "server-only";
import { randomUUID } from "node:crypto";
import { readStorageJson, writeStorageJson } from "@/lib/storage-json";
import { supabaseAdmin } from "@/lib/supabase";
import type { Session } from "@/lib/session";

// Usuarios con rol "nombres" guardados en el bucket privado: no hace falta modificar restricciones SQL existentes.
const USERS_PATH = "_nombres/usuarios.json";

export type NombreUser = {
  id: string; // "nom-user-<uuid>" o "rul-user-<uuid>"
  username: string;
  full_name: string;
  role: "nombres" | "ruleta";
  password_hash: string;
  is_active: boolean;
  created_at: string;
};

type UsersFile = { users: NombreUser[] };

export const isNombreUserId = (id: string) => id.startsWith("nom-user-") || id.startsWith("rul-user-");

export async function readNombreUsers(): Promise<NombreUser[]> {
  return (await readStorageJson<UsersFile>(USERS_PATH))?.users ?? [];
}

export async function findNombreUserByUsername(username: string): Promise<NombreUser | null> {
  const clean = username.trim().toLowerCase();
  const users = await readNombreUsers();
  return users.find((u) => u.username === clean) ?? null;
}

export async function findNombreUserById(id: string): Promise<NombreUser | null> {
  const users = await readNombreUsers();
  return users.find((u) => u.id === id) ?? null;
}

export async function createNombreUser(data: {
  username: string;
  full_name: string;
  password_hash: string;
  role?: "nombres" | "ruleta";
}): Promise<NombreUser> {
  const role = data.role === "ruleta" ? "ruleta" : "nombres";
  const username = data.username.trim().toLowerCase();
  const users = await readNombreUsers();
  if (users.some((u) => u.username === username)) {
    throw new Error("Ese usuario ya existe");
  }
  const user: NombreUser = {
    id: `${role === "ruleta" ? "rul-user-" : "nom-user-"}${randomUUID()}`,
    username,
    full_name: data.full_name.trim(),
    role,
    password_hash: data.password_hash,
    is_active: true,
    created_at: new Date().toISOString(),
  };
  await writeStorageJson(USERS_PATH, { users: [...users, user] } satisfies UsersFile);
  return user;
}

export async function updateNombreUser(
  id: string,
  patch: { password_hash?: string; is_active?: boolean },
): Promise<boolean> {
  const users = await readNombreUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx < 0) return false;
  const current = users[idx];
  users[idx] = {
    ...current,
    ...(patch.password_hash !== undefined ? { password_hash: patch.password_hash } : {}),
    ...(patch.is_active !== undefined ? { is_active: patch.is_active } : {}),
  };
  await writeStorageJson(USERS_PATH, { users } satisfies UsersFile);
  return true;
}

// Verifica que la sesión pertenezca a un usuario activo (también cuando se desactiva después de iniciar sesión).
export async function isSessionUserActive(session: Session | null): Promise<boolean> {
  if (!session) return false;
  if (session.uid === "env-admin") return true;
  if (isNombreUserId(session.uid)) {
    const u = await findNombreUserById(session.uid).catch(() => null);
    return !!u?.is_active;
  }
  const { data, error } = await supabaseAdmin()
    .from("app_users")
    .select("is_active")
    .eq("id", session.uid)
    .maybeSingle();
  if (error) return false;
  return !!data?.is_active;
}
