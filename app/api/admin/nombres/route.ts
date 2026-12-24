import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { readModo, writeModo } from "@/lib/cadetes-store";
import { writeWheelState } from "@/lib/wheel-state";
import { combinarNombres, parsearNombresTexto, validarNombres } from "@/lib/nombres";
import { readNombres, readNombreDraws, removeNombreDraws, writeNombres, logNombreAuditoria } from "@/lib/nombres-store";
import { isSessionUserActive } from "@/lib/nombres-users";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres";
  if (!session || (!isAdmin && !isNombres)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = String(body?.action ?? "");

  if (isNombres) {
    if (!(await isSessionUserActive(session))) {
      return NextResponse.json({ error: "Tu usuario está desactivado" }, { status: 403 });
    }
    if (action !== "reiniciar-ganadores") {
      return NextResponse.json({ error: "Tu usuario no tiene permiso para modificar la lista de participantes." }, { status: 403 });
    }
    if ((await readModo()) !== "nombres") {
      return NextResponse.json({ error: "El módulo Solo nombres no está activo en este momento." }, { status: 403 });
    }
  }

  try {
    if (action === "agregar") {
      const actual = (await readNombres())?.nombres ?? [];
      let nuevos;
      if (Array.isArray(body?.nombres)) {
        nuevos = validarNombres(body.nombres);
      } else if (typeof body?.texto === "string") {
        const parsed = parsearNombresTexto(body.texto);
        if (!parsed.items.length) {
          return NextResponse.json({ error: "Escribe al menos un nombre válido (mínimo 2 letras)." }, { status: 400 });
        }
        nuevos = parsed.items;
      } else {
        return NextResponse.json({ error: "Faltan los nombres a agregar." }, { status: 400 });
      }
      const { lista, agregados, repetidos } = combinarNombres(actual, nuevos);
      await writeNombres(lista, session.name);
      await logNombreAuditoria({
        usuario: session.name,
        rol: "admin",
        accion: "agregar_nombres",
        detalle: `Agregó ${agregados} nombre${agregados === 1 ? "" : "s"}${repetidos ? ` (${repetidos} repetido${repetidos === 1 ? "" : "s"} omitido${repetidos === 1 ? "" : "s"})` : ""}`,
      });
      return NextResponse.json({ ok: true, total: lista.length, agregados, repetidos, nombres: lista });
    }

    if (action === "reemplazar") {
      const lista = validarNombres(body?.nombres);
      await writeNombres(lista, session.name);
      await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
      await logNombreAuditoria({
        usuario: session.name,
        rol: "admin",
        accion: "reemplazar_lista",
        detalle: `Reemplazó la lista completa (${lista.length} nombres)`,
      });
      return NextResponse.json({ ok: true, total: lista.length, nombres: lista });
    }

    if (action === "quitar") {
      const id = String(body?.id ?? "");
      if (!id) return NextResponse.json({ error: "Falta el identificador del nombre." }, { status: 400 });
      const actual = (await readNombres())?.nombres ?? [];
      const removed = actual.find((item) => item.id === id);
      const resto = actual.filter((item) => item.id !== id);
      if (resto.length === actual.length) {
        return NextResponse.json({ error: "Ese nombre no está en la lista." }, { status: 404 });
      }
      await writeNombres(resto, session.name);
      let modo = await readModo();
      if (!resto.length && modo === "nombres") {
        await writeModo("normal", session.name);
        modo = "normal";
        await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
      }
      await logNombreAuditoria({
        usuario: session.name,
        rol: "admin",
        accion: "quitar_nombre",
        detalle: `Quitó de la lista: ${removed?.nombre ?? id}`,
      });
      return NextResponse.json({ ok: true, total: resto.length, modo, nombres: resto });
    }

    if (action === "limpiar") {
      const prevCount = (await readNombres())?.nombres.length ?? 0;
      await writeNombres([], session.name);
      let modo = await readModo();
      if (modo === "nombres") {
        await writeModo("normal", session.name);
        modo = "normal";
        await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
      }
      await logNombreAuditoria({
        usuario: session.name,
        rol: "admin",
        accion: "limpiar_lista",
        detalle: `Limpió la lista completa (${prevCount} nombres)`,
      });
      return NextResponse.json({ ok: true, total: 0, modo, nombres: [] });
    }

    if (action === "reiniciar-ganadores") {
      const prevDraws = await readNombreDraws();
      await removeNombreDraws(null);
      await writeWheelState({ closed: null, at: new Date().toISOString() }).catch(() => {});
      await logNombreAuditoria({
        usuario: session.name,
        rol: isNombres ? "nombres" : "admin",
        accion: "reiniciar_ganadores",
        detalle: `Reinició todos los ganadores (${prevDraws.length})`,
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Acción desconocida." }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "No se pudo guardar la lista de nombres." },
      { status: 400 },
    );
  }
}
