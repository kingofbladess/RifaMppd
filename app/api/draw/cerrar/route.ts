import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { writeWheelState } from "@/lib/wheel-state";
import { readModo } from "@/lib/cadetes-store";
import { isSessionUserActive } from "@/lib/nombres-users";

export const runtime = "nodejs";

// Admin (o rol "nombres" cuando su modo está activo) cerró el cartel del ganador: la TV espejo lo cierra también.
export async function POST(req: Request) {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres";
  const isRuleta = session?.role === "ruleta";
  if (!session || (!isAdmin && !isNombres && !isRuleta)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  if (isNombres || isRuleta) {
    const [active, modo] = await Promise.all([isSessionUserActive(session), readModo()]);
    if (!active) return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
    if (isNombres && modo !== "nombres") return NextResponse.json({ error: "El módulo Solo nombres no está activo" }, { status: 403 });
    if (isRuleta && modo !== "normal") return NextResponse.json({ error: "La ruleta principal no está activa" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { participantId?: unknown } | null;
  const id = typeof body?.participantId === "string" ? body.participantId : "";
  if (!id) return NextResponse.json({ error: "Falta el ganador" }, { status: 400 });
  try {
    await writeWheelState({ closed: id, at: new Date().toISOString() });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("cerrar", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
