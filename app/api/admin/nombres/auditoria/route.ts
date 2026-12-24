import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { readNombreAuditoria } from "@/lib/nombres-store";
import { horaVe } from "@/lib/ganadores";

export const dynamic = "force-dynamic";

const ACCION_LABEL: Record<string, string> = {
  sortear: "Sorteo",
  quitar_ganador: "Quitar ganador",
  reiniciar_ganadores: "Reiniciar ganadores",
  agregar_nombres: "Agregar nombres",
  reemplazar_lista: "Reemplazar lista",
  quitar_nombre: "Quitar nombre",
  limpiar_lista: "Limpiar lista",
  cambiar_modo: "Cambiar modo",
};

// Exportación CSV de auditoría del módulo "Solo nombres" (solo admin).
export async function GET() {
  if ((await getSession())?.role !== "admin") return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const eventos = await readNombreAuditoria();
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [
    ["Fecha y hora", "Usuario", "Rol", "Acción", "Detalle"],
    ...eventos.map((e) => [
      horaVe(e.at),
      e.usuario,
      e.rol === "admin" ? "Administrador" : "Operador Solo nombres",
      ACCION_LABEL[e.accion] ?? e.accion,
      e.detalle,
    ]),
  ];
  const csv = "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="auditoria-solo-nombres.csv"',
      "Cache-Control": "no-store",
    },
  });
}
