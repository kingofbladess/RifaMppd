import "server-only";
import { readStorageJson, writeStorageJson } from "@/lib/storage-json";
import type { NombreItem } from "@/lib/nombres";
import type { WheelParticipant } from "@/components/Wheel";

// Todo en JSON del bucket privado: no hace falta SQL nuevo en Supabase.
const LISTA = "_nombres/lista.json";
const GANADORES = "_nombres/ganadores.json";
const AUDITORIA = "_nombres/auditoria.json";
const MAX_AUDITORIA = 500;

export type ListaNombres = { nombres: NombreItem[]; updated_at: string; updated_by: string };
export type GanadorNombre = { id: string; nombre: string; at: string };
type GanadoresFile = { draws: GanadorNombre[] };

export type AccionAuditoria =
  | "sortear"
  | "quitar_ganador"
  | "reiniciar_ganadores"
  | "agregar_nombres"
  | "reemplazar_lista"
  | "quitar_nombre"
  | "limpiar_lista"
  | "cambiar_modo";

export type EventoAuditoria = {
  at: string;
  usuario: string;
  rol: "admin" | "nombres";
  accion: AccionAuditoria;
  detalle: string;
};
type AuditoriaFile = { eventos: EventoAuditoria[] };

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

// Registro de actividad del módulo "Solo nombres" (los más recientes primero).
export async function readNombreAuditoria(): Promise<EventoAuditoria[]> {
  const eventos = (await readStorageJson<AuditoriaFile>(AUDITORIA))?.eventos ?? [];
  return [...eventos].reverse();
}

export async function logNombreAuditoria(ev: Omit<EventoAuditoria, "at">): Promise<void> {
  try {
    const cur = (await readStorageJson<AuditoriaFile>(AUDITORIA))?.eventos ?? [];
    const entry: EventoAuditoria = { ...ev, at: new Date().toISOString() };
    const next = [...cur, entry].slice(-MAX_AUDITORIA);
    await writeStorageJson(AUDITORIA, { eventos: next } satisfies AuditoriaFile);
  } catch (e) {
    console.warn("auditoria nombres:", (e as Error).message);
  }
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
