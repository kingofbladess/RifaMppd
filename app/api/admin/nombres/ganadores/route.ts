import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { readNombreDraws } from "@/lib/nombres-store";
import { isSessionUserActive } from "@/lib/nombres-users";
import { horaVe } from "@/lib/ganadores";

export const dynamic = "force-dynamic";

// CSV para Excel (separador ";" y BOM UTF-8 para abrir tildes y eñes correctamente).
export async function GET() {
  const session = await getSession();
  const allowed = session?.role === "admin" || (session?.role === "nombres" && (await isSessionUserActive(session)));
  if (!allowed) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const draws = await readNombreDraws();
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["N°", "Nombre", "Hora del sorteo"],
    ...draws.map((d, i) => [i + 1, d.nombre, horaVe(d.at)]),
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
