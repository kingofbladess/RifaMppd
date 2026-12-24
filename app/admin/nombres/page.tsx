import NombresManager from "@/components/NombresManager";
import { getSession } from "@/lib/auth";
import { readCadetes, readModo } from "@/lib/cadetes-store";
import { readNombreDraws, readNombres } from "@/lib/nombres-store";
import type { Modo } from "@/lib/cadetes";

export const dynamic = "force-dynamic";

export default async function NombresPage() {
  if ((await getSession())?.role !== "admin") return <main className="container tema">No autorizado</main>;

  let modo: Modo = "normal";
  let lista = null;
  let draws: Awaited<ReturnType<typeof readNombreDraws>> = [];
  let hasCadetes = false;
  let loadError = "";

  try {
    const [m, l, d, c] = await Promise.all([readModo(), readNombres(), readNombreDraws(), readCadetes()]);
    modo = m;
    lista = l;
    draws = d;
    hasCadetes = !!(c?.cadetes.length);
  } catch (e) {
    loadError = (e as Error).message;
  }

  return (
    <NombresManager
      initialModo={modo}
      initialNombres={lista?.nombres ?? []}
      initialDraws={draws}
      updatedBy={lista?.updated_by ?? null}
      updatedAt={lista?.updated_at ?? null}
      hasCadetes={hasCadetes}
      loadError={loadError}
    />
  );
}
