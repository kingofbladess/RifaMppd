import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { writeWheelSpeed } from "@/lib/wheel-state";
import { readModo } from "@/lib/cadetes-store";
import { isSessionUserActive } from "@/lib/nombres-users";
import { normalizeWheelSpeed } from "@/lib/wheel-speed";

export const runtime = "nodejs";

// Guarda la velocidad de giro de la ruleta para que persista y se sincronice con la TV espejo.
export async function POST(req: Request) {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres";
  const isRuleta = session?.role === "ruleta";
  if (!session || (!isAdmin && !isNombres && !isRuleta)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  if (isNombres || isRuleta) {
    const [active, modo] = await Promise.all([isSessionUserActive(session), readModo()]);
    if (!active) return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
    if (isNombres && modo !== "nombres") return NextResponse.json({ error: "El módulo Solo nombres no está activo" }, { status: 403 });
    if (isRuleta && modo !== "normal") return NextResponse.json({ error: "La ruleta principal no está activa" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { speed?: unknown } | null;
  const normalized = normalizeWheelSpeed(body?.speed);
  try {
    const speed = await writeWheelSpeed(normalized);
    return NextResponse.json({ ok: true, speed });
  } catch (e) {
    console.error("velocidad", e);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
