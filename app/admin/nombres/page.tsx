import NombresManager from "@/components/NombresManager";
import { getSession } from "@/lib/auth";
import { readCadetes, readModo } from "@/lib/cadetes-store";
import { readNombreAuditoria, readNombreDraws, readNombres, type EventoAuditoria } from "@/lib/nombres-store";
import type { Modo } from "@/lib/cadetes";

export const dynamic = "force-dynamic";

export default async function NombresPage() {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres";
  if (!session || (!isAdmin && !isNombres)) {
    return <main className="container tema">No autorizado</main>;
  }

  let modo: Modo = "normal";
  let lista = null;
  let draws: Awaited<ReturnType<typeof readNombreDraws>> = [];
  let auditoria: EventoAuditoria[] = [];
  let hasCadetes = false;
  let loadError = "";

  try {
    const [m, l, d, c, a] = await Promise.all([
      readModo(),
      readNombres(),
      readNombreDraws(),
      isAdmin ? readCadetes() : Promise.resolve(null),
      isAdmin ? readNombreAuditoria() : Promise.resolve([]),
    ]);
    modo = m;
    lista = l;
    draws = d;
    hasCadetes = !!(c?.cadetes.length);
    auditoria = a;
  } catch (e) {
    loadError = (e as Error).message;
  }

  return (
    <NombresManager
      isAdmin={isAdmin}
      initialModo={modo}
      initialNombres={lista?.nombres ?? []}
      initialDraws={draws}
      initialAuditoria={auditoria}
      updatedBy={lista?.updated_by ?? null}
      updatedAt={lista?.updated_at ?? null}
      hasCadetes={hasCadetes}
      loadError={loadError}
    />
  );
}
