import { after, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { seeOther } from "@/lib/redirect";
import { readCadetes, writeModo } from "@/lib/cadetes-store";
import { readNombres, logNombreAuditoria } from "@/lib/nombres-store";
import { writeWheelState } from "@/lib/wheel-state";
import type { Modo } from "@/lib/cadetes";

export const runtime = "nodejs";

// Cambia entre los modos de ruleta: normal, cadetes o solo nombres. La TV lo detecta y se recarga sola.
export async function POST(req: Request) {
  const session = await getSession();
  if (session?.role !== "admin") return NextResponse.json({ error: "Solo el administrador" }, { status: 403 });

  const wantsJson =
    (req.headers.get("accept") ?? "").includes("application/json") ||
    (req.headers.get("content-type") ?? "").includes("application/json");
  const fail = (msg: string, status = 409) =>
    wantsJson ? NextResponse.json({ error: msg }, { status }) : seeOther(`/admin/nombres?error=${encodeURIComponent(msg)}`);

  try {
    let rawModo = "";
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await req.json().catch(() => null)) as { modo?: unknown } | null;
      rawModo = String(body?.modo ?? "");
    } else {
      rawModo = String((await req.formData()).get("modo") ?? "");
    }

    if (rawModo !== "normal" && rawModo !== "cadetes" && rawModo !== "nombres") {
      return fail("Modo desconocido.", 400);
    }
    const modo: Modo = rawModo;

    if (modo === "cadetes" && !(await readCadetes())?.cadetes.length) {
      return fail("Carga primero la lista de cadetes en su módulo.");
    }
    if (modo === "nombres" && !(await readNombres())?.nombres.length) {
      return fail("Agrega al menos un nombre antes de activar esta ruleta.");
    }

    await Promise.all([
      writeModo(modo, session.name),
      writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {}),
    ]);
    after(() =>
      logNombreAuditoria({
        usuario: session.name,
        rol: "admin",
        accion: "cambiar_modo",
        detalle: `Cambió modo a: ${modo}`,
      }),
    );

    return wantsJson ? NextResponse.json({ ok: true, modo }) : seeOther(`/admin/nombres?ok=${modo}`);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "No se pudo cambiar el modo.", 500);
  }
}
