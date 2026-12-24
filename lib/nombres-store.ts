import "server-only";
import { readStorageJson, writeStorageJson } from "@/lib/storage-json";
import type { NombreItem } from "@/lib/nombres";
import type { WheelParticipant } from "@/components/Wheel";

// Todo en JSON del bucket privado: no hace falta SQL nuevo en Supabase.
const LISTA = "_nombres/lista.json";
const GANADORES = "_nombres/ganadores.json";

export type ListaNombres = { nombres: NombreItem[]; updated_at: string; updated_by: string };
export type GanadorNombre = { id: string; nombre: string; at: string };
type GanadoresFile = { draws: GanadorNombre[] };

export async function readNombres(): Promise<ListaNombres | null> {
  return readStorageJson<ListaNombres>(LISTA);
}

export async function writeNombres(nombres: NombreItem[], by: string): Promise<void> {
  await writeStorageJson(LISTA, { nombres, updated_by: by, updated_at: new Date().toISOString() } satisfies ListaNombres);
}

export async function readNombreDraws(): Promise<GanadorNombre[]> {
  return (await readStorageJson<GanadoresFile>(GANADORES))?.draws ?? [];
}

// Solo el admin sortea (una pantalla a la vez): leer, agregar y guardar basta.
export async function addNombreDraw(item: NombreItem): Promise<GanadorNombre> {
  const cur = await readNombreDraws();
  const existing = cur.find((d) => d.id === item.id);
  if (existing) return existing;
  const entry: GanadorNombre = { id: item.id, nombre: item.nombre, at: new Date().toISOString() };
  await writeStorageJson(GANADORES, { draws: [...cur, entry] } satisfies GanadoresFile);
  return entry;
}

// Sin id: borra todos los ganadores del módulo "Solo nombres".
export async function removeNombreDraws(id: string | null): Promise<void> {
  const cur = await readNombreDraws();
  await writeStorageJson(GANADORES, { draws: id ? cur.filter((d) => d.id !== id) : [] } satisfies GanadoresFile);
}

// Datos para /ruleta cuando el modo "nombres" está activo: estrictamente aislado (sin fotos, cédulas ni otras ruletas).
export async function getNombresWheel(): Promise<{
  participants: WheelParticipant[];
  winners: WheelParticipant[];
  drawIds: string[];
  otherWinners: WheelParticipant[];
}> {
  const [lista, draws] = await Promise.all([readNombres(), readNombreDraws()]);
  const nombres = lista?.nombres ?? [];
  const posById = new Map(nombres.map((item, i) => [item.id, i + 1]));
  const won = new Set(draws.map((d) => d.id));
  return {
    participants: nombres
      .filter((item) => !won.has(item.id))
      .map((item) => ({
        id: item.id,
        name: item.nombre,
        number: posById.get(item.id) ?? 0,
        cedula: "",
        rank: null,
        photoUrl: null,
      })),
    winners: [...draws].reverse().map((d) => ({
      id: d.id,
      name: d.nombre,
      number: posById.get(d.id) ?? 0,
      cedula: "",
      rank: null,
      photoUrl: null,
    })),
    drawIds: draws.map((d) => d.id),
    otherWinners: [],
  };
}
