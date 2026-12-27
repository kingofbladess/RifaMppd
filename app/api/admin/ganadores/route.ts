import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { informeGanadores, informeSoloNombres, horaVe } from "@/lib/ganadores";
import { isSessionUserActive } from "@/lib/nombres-users";

export const dynamic = "force-dynamic";

// Excel (CSV con ";" y BOM: Excel en español lo abre en columnas y con acentos).
// Soporta ?modulo=principal | cadetes | nombres para admin; el rol "nombres" siempre descarga solo los suyos.
export async function GET(req: Request) {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres" && (await isSessionUserActive(session));
  const isRuleta = session?.role === "ruleta" && (await isSessionUserActive(session));
  if (!session || (!isAdmin && !isNombres && !isRuleta)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const modulo = isNombres ? "nombres" : isRuleta ? "principal" : (new URL(req.url).searchParams.get("modulo") ?? "").toLowerCase();
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

  if (modulo === "nombres") {
    const { ganadores } = await informeSoloNombres();
    const rows = [
      ["N°", "Nombre", "Hora del sorteo"],
      ...ganadores.map((g, i) => [i + 1, g.nombre, horaVe(g.hora)]),
    ];
    const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="ganadores-solo-nombres.csv"',
        "Cache-Control": "no-store",
      },
    });
  }

  const { ganadores } = await informeGanadores(false);
  const filtrados =
    modulo === "principal"
      ? ganadores.filter((g) => g.ruleta === "Principal")
      : modulo === "cadetes"
        ? ganadores.filter((g) => g.ruleta === "Cadetes")
        : ganadores;
  const filename =
    modulo === "principal"
      ? "ganadores-principal.csv"
      : modulo === "cadetes"
        ? "ganadores-cadetes.csv"
        : "ganadores-rifa.csv";

  const rows = [
    ["N°", "Ruleta", "Nombre", "Cédula", "Grado", "Dependencia", "N° de rifa", "Hora del sorteo"],
    ...filtrados.map((g, i) => [
      modulo ? i + 1 : g.orden,
      g.ruleta,
      g.nombre,
      g.cedula,
      g.grado,
      g.dependencia,
      g.numero ?? "",
      horaVe(g.hora),
    ]),
  ];
  const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
