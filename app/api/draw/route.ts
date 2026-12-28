import { after, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { getActiveRaffle, fetchAll } from "@/lib/participants";
import { readWheelState } from "@/lib/wheel-state";
import { normalizeWheelSpeed } from "@/lib/wheel-speed";
import { getSession } from "@/lib/auth";
import { readEligibilityList } from "@/lib/raffle-eligibility-store";
import { eligibleRafflePool } from "@/lib/raffle-eligibility";
import { elegirGanador } from "@/lib/grados";
import { readModo, cadetesRegistrados, readCadetDraws, addCadetDraw, excluidosRuletaNormal } from "@/lib/cadetes-store";
import { cadeteId, elegirCadete } from "@/lib/cadetes";
import { readNombres, readNombreDraws, addNombreDraw, logNombreAuditoria } from "@/lib/nombres-store";
import { elegirNombre } from "@/lib/nombres";
import { isSessionUserActive } from "@/lib/nombres-users";
import type { Session } from "@/lib/session";

export const runtime = "nodejs";

// Lista de sorteos en orden: la pantalla espejo (TV) la consulta seguido para repetir cada giro.
export async function GET() {
  // Lecturas iniciales en paralelo (incluyendo estado de cierre del cartel) para que la TV espejo responda al instante.
  let session, raffle, modo, state;
  try {
    [session, raffle, modo, state] = await Promise.all([
      getSession(),
      getActiveRaffle(),
      readModo(),
      readWheelState().catch(() => null),
    ]);
  } catch (e) {
    return NextResponse.json({ error: (e as { message?: string })?.message ?? "Error" }, { status: 503 });
  }
  const speed = normalizeWheelSpeed(state?.speed);
  if (session?.role === "nombres" && modo !== "nombres") {
    return NextResponse.json({ modo, draws: [], closed: null, speed }, { headers: { "Cache-Control": "no-store" } });
  }
  if (session?.role === "ruleta" && modo !== "normal") {
    return NextResponse.json({ modo, draws: [], closed: null, speed }, { headers: { "Cache-Control": "no-store" } });
  }
  if (modo === "nombres") {
    try {
      const draws = await readNombreDraws();
      return NextResponse.json({ modo, draws: draws.map((d) => ({ participantId: d.id })), closed: state?.closed ?? null, speed },
        { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return NextResponse.json({ error: (e as { message?: string })?.message ?? "Error" }, { status: 503 });
    }
  }
  if (modo === "cadetes") {
    try {
      const cedulas = await readCadetDraws();
      return NextResponse.json({ modo, draws: cedulas.map((c) => ({ participantId: cadeteId(c) })), closed: state?.closed ?? null, speed },
        { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      return NextResponse.json({ error: (e as { message?: string }).message ?? "Error" }, { status: 503 });
    }
  }
  if (!raffle) return NextResponse.json({ modo, draws: [], speed }, { headers: { "Cache-Control": "no-store" } });
  // En tandas: Supabase entrega como máximo 1000 filas por consulta y la TV debe ver la lista completa.
  const sb = supabaseAdmin();
  try {
    const data = await fetchAll<{ participant_id: string }>((from, to) => sb.from("draws").select("participant_id")
      .eq("raffle_id", raffle.id).order("created_at", { ascending: true }).order("id").range(from, to));
    // closed: el último ganador al que el admin le cerró el cartel (la TV cierra el suyo igual).
    return NextResponse.json({ modo, draws: data.map((d) => ({ participantId: d.participant_id })), closed: state?.closed ?? null, speed },
      { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as { message?: string }).message ?? "Error" }, { status: 500 });
  }
}

// El ganador se elige en el servidor (aleatorio criptográfico) con igual probabilidad (1/N) para todos.
// La ruleta del navegador solo anima hasta el resultado.
export async function POST(req: Request) {
  // Lecturas iniciales en paralelo para responder lo más rápido posible.
  const [session, body, modo, raffle] = await Promise.all([
    getSession(),
    req.json().catch(() => null) as Promise<{ ids?: unknown; modo?: unknown } | null>,
    readModo().catch(() => null),
    getActiveRaffle().catch(() => undefined),
  ]);
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres";
  const isRuleta = session?.role === "ruleta";
  if (!session || (!isAdmin && !isNombres && !isRuleta)) {
    return NextResponse.json({ error: "No tienes permiso para girar la ruleta" }, { status: 403 });
  }
  if (!modo) return NextResponse.json({ error: "No se pudo leer el estado de la ruleta" }, { status: 503 });
  if (isNombres && modo !== "nombres") {
    return NextResponse.json({ error: "El módulo Solo nombres no está activo en este momento." }, { status: 403 });
  }
  if (isRuleta && modo !== "normal") {
    return NextResponse.json({ error: "La ruleta principal no está activa en este momento." }, { status: 403 });
  }
  // Siempre responde JSON (nunca una página de error), para que la ruleta sepa qué pasó y no se quede pegada.
  try {
    return await drawWinner(body, modo, session, raffle);
  } catch (e) {
    console.error("draw", e);
    return NextResponse.json({ error: (e as { message?: string })?.message ?? "Error al sortear" }, { status: 500 });
  }
}

type ActiveRaffle = Awaited<ReturnType<typeof getActiveRaffle>>;

async function drawWinner(body: { ids?: unknown; modo?: unknown } | null, modo: "normal" | "cadetes" | "nombres", session: Session, raffle: ActiveRaffle | undefined) {
  // La pantalla manda quiénes tiene en su ruleta: así nunca sale alguien inscrito después de abrirla
  // (no estaría dibujado y el sorteo quedaría guardado sin verse).
  const onScreen = Array.isArray(body?.ids) ? new Set(body.ids.map(String)) : null;
  // La pantalla se abrió con la otra ruleta (cambiaron el modo en el panel): debe recargarse antes de girar.
  // Los mensajes de la ruleta nunca dicen "cadetes": se ven en pantalla y el público no debe notar el cambio.
  if (typeof body?.modo === "string" && body.modo !== modo)
    return NextResponse.json({ error: "La lista de la ruleta cambió. Recarga la página." }, { status: 409 });
  if (modo === "nombres") return drawNombre(onScreen, session);
  if (modo === "cadetes") return drawCadet(onScreen, raffle ?? null);
  if (raffle === undefined) return NextResponse.json({ error: "No se pudo leer la rifa activa" }, { status: 503 });
  if (!raffle) return NextResponse.json({ error: "No hay rifa activa" }, { status: 409 });
  const sb = supabaseAdmin();

  let eligibility: Awaited<ReturnType<typeof readEligibilityList>>;
  let participants: { id: string; rank: string | null; document_number: string }[];
  let prev: { participant_id: string }[];
  let excluido: Awaited<ReturnType<typeof excluidosRuletaNormal>>;
  let active = true;
  try {
    [eligibility, participants, prev, excluido, active] = await Promise.all([
      readEligibilityList(raffle.id),
      fetchAll<{ id: string; rank: string | null; document_number: string }>((from, to) => sb.from("participants").select("id, rank, document_number").eq("raffle_id", raffle.id).order("id").range(from, to)),
      fetchAll<{ participant_id: string }>((from, to) => sb.from("draws").select("participant_id").eq("raffle_id", raffle.id).order("id").range(from, to)),
      excluidosRuletaNormal(),
      session.role === "ruleta" ? isSessionUserActive(session) : Promise.resolve(true),
    ]);
  } catch (e) {
    return NextResponse.json({ error: (e as { message?: string }).message ?? "Error al leer participantes" }, { status: 500 });
  }
  if (!active) return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
  if (!eligibility?.document_numbers.length) return NextResponse.json({ error: "Carga primero la lista de participantes de la rifa en el panel del administrador." }, { status: 409 });

  const won = new Set(prev.map((d) => d.participant_id));
  // Cada ruleta tiene sus propios participantes: los de la lista de cadetes no participan en la normal
  // (salvo un colado registrado con grado militar, que no entra en la de cadetes).
  const available = eligibleRafflePool(participants, eligibility.document_numbers, won)
    .filter((p) => !excluido(p.document_number, p.rank));
  if (!available.length) return NextResponse.json({ error: "No quedan participantes de la lista registrados y sin premio." }, { status: 409 });
  const pool = available.filter((p) => !onScreen || onScreen.has(p.id));
  if (!pool.length) return NextResponse.json({ error: "Los participantes elegibles no están en esta pantalla. Recarga la ruleta." }, { status: 409 });

  // Si dos pantallas sortean a la vez y sale la misma persona, la base lo rechaza (índice único) y se elige otra.
  const pick = () => elegirGanador(pool, randomInt);
  let winner = pick(), draw = null;
  let transientRetried = false;
  // Si el pool queda vacío no hay candidatos elegibles para sortear.
  if (!winner) return NextResponse.json({ error: "No quedan participantes que puedan ganar" }, { status: 409 });
  for (let attempt = 0; attempt < 5 && winner; attempt++) {
    const { data, error: e2 } = await sb.from("draws")
      .insert({ raffle_id: raffle.id, participant_id: winner.id })
      .select("id, created_at").single();
    if (!e2) { draw = data; break; }
    if (e2.code !== "23505") {
      // Error de red al guardar: puede que la base sí lo haya guardado y solo se perdió la respuesta.
      // Se revisa antes de rendirse, para no dejar un ganador guardado que nadie vio.
      const { data: saved } = await sb.from("draws").select("id, created_at")
        .eq("raffle_id", raffle.id).eq("participant_id", winner.id).maybeSingle();
      if (saved) { draw = saved; break; }
      if (!transientRetried) { transientRetried = true; continue; }
      return NextResponse.json({ error: e2.message }, { status: 500 });
    }
    pool.splice(pool.indexOf(winner), 1);
    winner = pick();
  }
  if (!draw) return NextResponse.json({ error: "No quedan participantes sin premio" }, { status: 409 });

  return NextResponse.json({ participantId: winner!.id, drawId: draw.id, at: draw.created_at });
}

// Ruleta de cadetes: misma probabilidad para todos los cadetes registrados que no han ganado (sin regla por grado).
async function drawCadet(onScreen: Set<string> | null, raffle: ActiveRaffle) {
  const [{ lista, registrados }, ganados] = await Promise.all([cadetesRegistrados(raffle?.id ?? null), readCadetDraws()]);
  if (!lista.length) return NextResponse.json({ error: "Carga primero la lista de participantes en el panel del administrador." }, { status: 409 });
  if (!registrados.length) return NextResponse.json({ error: "Ningún participante de la lista se ha registrado todavía." }, { status: 409 });
  const won = new Set(ganados);
  const available = registrados.filter((c) => !won.has(c.cedula));
  if (!available.length) return NextResponse.json({ error: "No quedan participantes sin premio." }, { status: 409 });
  const pool = available.filter((c) => !onScreen || onScreen.has(cadeteId(c.cedula)));
  if (!pool.length) return NextResponse.json({ error: "Los participantes disponibles no están en esta pantalla. Recarga la ruleta." }, { status: 409 });
  const winner = elegirCadete(pool, randomInt)!;
  await addCadetDraw(winner.cedula);
  return NextResponse.json({ participantId: cadeteId(winner.cedula), at: new Date().toISOString() });
}

// Ruleta solo nombres: misma probabilidad para todos los nombres disponibles (sin fotos, cédula ni grado).
async function drawNombre(onScreen: Set<string> | null, session: Session) {
  const [lista, draws, active] = await Promise.all([
    readNombres(),
    readNombreDraws(),
    session.role === "nombres" ? isSessionUserActive(session) : Promise.resolve(true),
  ]);
  if (!active) return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
  const nombres = lista?.nombres ?? [];
  if (!nombres.length) return NextResponse.json({ error: "Carga primero la lista de nombres en el panel del administrador." }, { status: 409 });
  const won = new Set(draws.map((d) => d.id));
  const available = nombres.filter((item) => !won.has(item.id));
  if (!available.length) return NextResponse.json({ error: "No quedan participantes sin premio." }, { status: 409 });
  const pool = available.filter((item) => !onScreen || onScreen.has(item.id));
  if (!pool.length) return NextResponse.json({ error: "Los participantes disponibles no están en esta pantalla. Recarga la ruleta." }, { status: 409 });
  const winner = elegirNombre(pool, randomInt)!;
  const saved = await addNombreDraw(winner, draws);
  after(() =>
    logNombreAuditoria({
      usuario: session.name,
      rol: session.role === "nombres" ? "nombres" : "admin",
      accion: "sortear",
      detalle: `Salió ganador: ${winner.nombre}`,
    }),
  );
  return NextResponse.json({ participantId: saved.id, at: saved.at });
}
