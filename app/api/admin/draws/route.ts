import { after, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getActiveRaffle } from "@/lib/participants";
import { writeWheelState } from "@/lib/wheel-state";
import { readModo, removeCadetDraws } from "@/lib/cadetes-store";
import { cedulaDeId } from "@/lib/cadetes";
import { esNombreId } from "@/lib/nombres";
import { logNombreAuditoria, readNombreDraws, removeNombreDraws } from "@/lib/nombres-store";
import { getSession } from "@/lib/auth";
import { isSessionUserActive } from "@/lib/nombres-users";

export const runtime = "nodejs";

// Admin puede quitar ganadores de cualquier ruleta; el rol "nombres" solo puede quitar ganadores de Solo nombres cuando ese modo está activo.
export async function DELETE(req: Request) {
  let session, body, modo;
  try {
    [session, body, modo] = await Promise.all([
      getSession(),
      req.json().catch(() => null) as Promise<{ participantId?: unknown; all?: unknown; modo?: unknown } | null>,
      readModo(),
    ]);
  } catch (e) {
    // Sin saber el modo no se borra nada: "quitar todos" podría borrar los ganadores de la otra ruleta.
    return NextResponse.json({ error: (e as Error).message }, { status: 503 });
  }
  if (!session || (session.role !== "admin" && session.role !== "nombres" && session.role !== "ruleta")) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  }
  // Ganadores de la ruleta de cadetes (id "cad-<cédula>", o "todos" con el modo cadetes activo).
  const cedula = typeof body?.participantId === "string" ? cedulaDeId(body.participantId) : null;
  if (typeof body?.modo === "string" && body.modo !== modo)
    return NextResponse.json({ error: "La lista de la ruleta cambió. Recarga la página." }, { status: 409 });
  const esNombre = typeof body?.participantId === "string" && esNombreId(body.participantId);
  if (session.role === "nombres" && (modo !== "nombres" || (!esNombre && body?.all !== true))) {
    return NextResponse.json({ error: "Tu usuario solo puede gestionar ganadores del módulo Solo nombres." }, { status: 403 });
  }
  if (session.role === "ruleta") {
    if (modo !== "normal" || cedula || esNombre) {
      return NextResponse.json({ error: "Tu usuario solo puede gestionar ganadores de la ruleta principal." }, { status: 403 });
    }
    if (!(await isSessionUserActive(session))) {
      return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
    }
  }
  if (esNombre || (body?.all === true && modo === "nombres")) {
    try {
      const targetId = esNombre ? (body!.participantId as string) : null;
      const [current, active] = await Promise.all([
        readNombreDraws(),
        session.role === "nombres" ? isSessionUserActive(session) : Promise.resolve(true),
      ]);
      if (!active) return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
      const target = targetId ? current.find((d) => d.id === targetId) : null;
      await Promise.all([
        removeNombreDraws(targetId, current),
        writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {}),
      ]);
      after(() =>
        logNombreAuditoria({
          usuario: session.name,
          rol: session.role === "nombres" ? "nombres" : "admin",
          accion: targetId ? "quitar_ganador" : "reiniciar_ganadores",
          detalle: targetId
            ? `Quitó ganador: ${target?.nombre ?? targetId}`
            : `Reinició todos los ganadores (${current.length})`,
        }),
      );
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }
  if (cedula || (body?.all === true && modo === "cadetes")) {
    try {
      await removeCadetDraws(cedula);
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }
    await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
    return NextResponse.json({ ok: true });
  }
  const raffle = await getActiveRaffle();
  if (!raffle) return NextResponse.json({ error: "No hay rifa activa" }, { status: 409 });
  const sb = supabaseAdmin();
  let query = sb.from("draws").delete().eq("raffle_id", raffle.id);
  if (typeof body?.participantId === "string" && body.participantId) query = query.eq("participant_id", body.participantId);
  else if (body?.all !== true) return NextResponse.json({ error: "Falta el ganador" }, { status: 400 });
  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Un ganador quitado puede volver a salir: se olvida el último cierre para que la TV no cierre su cartel antes de tiempo.
  await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
  return NextResponse.json({ ok: true });
}
