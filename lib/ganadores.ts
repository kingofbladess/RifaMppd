import "server-only";
import { supabaseAdmin } from "@/lib/supabase";
import { fetchAll, getActiveRaffle, signPhotos } from "@/lib/participants";
import { readStorageJson } from "@/lib/storage-json";
import { normalizeRaffleDocument } from "@/lib/raffle-eligibility";
import { formatCedula } from "@/lib/cedula";
import { CORRECCIONES } from "@/lib/ganadores-correcciones";
import { readCorte, despuesDelCorte } from "@/lib/ganadores-corte";
// Dependencia (columna "Área") de las listas de la rifa y de cadetes que se subieron (cédula → área).
import DEPENDENCIAS from "@/lib/dependencias-lista.json";

// Ganadores de todas las ruletas (principal, cadetes y solo nombres), en orden de sorteo, para el informe y el Excel.
export type Ganador = {
  orden: number; ruleta: "Principal" | "Cadetes" | "Solo nombres"; nombre: string; cedula: string; grado: string;
  numero: number | null; hora: string; photoPath: string | null; photoUrl: string | null; dependencia: string;
};

type NombreDrawRaw = { id: string; nombre: string; at: string };

// Solo los ganadores del módulo "Solo nombres" (sin tocar participants/draws: seguro para el rol "nombres").
export async function informeSoloNombres(): Promise<{ rifa: string; ganadores: Ganador[] }> {
  const [raffle, nom, corte] = await Promise.all([
    getActiveRaffle().catch(() => null),
    readStorageJson<{ draws?: NombreDrawRaw[] }>("_nombres/ganadores.json"),
    readCorte(),
  ]);
  const ganadores: Ganador[] = (nom?.draws ?? [])
    .filter((d) => despuesDelCorte(corte, d.at))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((d, i) => ({
      orden: i + 1,
      ruleta: "Solo nombres",
      nombre: d.nombre,
      cedula: "",
      grado: "",
      numero: null,
      hora: d.at,
      photoPath: null,
      photoUrl: null,
      dependencia: "",
    }));
  return { rifa: raffle?.name ?? "Rifa", ganadores };
}

export async function informeGanadores(conFotos: boolean): Promise<{ rifa: string; ganadores: Ganador[] }> {
  const raffle = await getActiveRaffle();
  if (!raffle) {
    const solo = await informeSoloNombres();
    return { rifa: solo.rifa, ganadores: solo.ganadores };
  }
  const sb = supabaseAdmin();
  type P = { id: string; full_name: string; document_number: string; rank: string | null; raffle_number: number; photo_path: string };
  const [inscritos, draws, cad, nom, corte, lista] = await Promise.all([
    fetchAll<P>((from, to) => sb.from("participants").select("id, full_name, document_number, rank, raffle_number, photo_path")
      .eq("raffle_id", raffle.id).order("id").range(from, to)),
    fetchAll<{ participant_id: string; created_at: string }>((from, to) => sb.from("draws").select("participant_id, created_at")
      .eq("raffle_id", raffle.id).order("created_at").range(from, to)),
    readStorageJson<{ draws?: { cedula: string; at: string }[] }>("_cadetes/ganadores.json"),
    readStorageJson<{ draws?: NombreDrawRaw[] }>("_nombres/ganadores.json"),
    readCorte(),
    readStorageJson<{ cadetes?: { cedula: string; conGrado?: true }[] }>("_cadetes/lista.json"),
  ]);
  // Agregados a la lista de cadetes con su grado militar: el informe muestra su grado real, no "Cadete".
  const cadeteConGrado = new Set((lista?.cadetes ?? []).filter((c) => c.conGrado).map((c) => c.cedula));
  const porId = new Map(inscritos.map((p) => [p.id, p]));
  const porCedula = new Map(inscritos.map((p) => [normalizeRaffleDocument(p.document_number) ?? p.document_number, p]));
  const fila = (ruleta: Ganador["ruleta"], p: P | undefined, cedula: string, hora: string): Ganador => ({
    orden: 0, ruleta, nombre: p?.full_name ?? "(registro borrado)", cedula: formatCedula(p?.document_number ?? cedula),
    grado: ruleta === "Cadetes" && !cadeteConGrado.has(cedula) ? "Cadete" : (p?.rank?.trim() || "Civil"), numero: p?.raffle_number ?? null, hora,
    photoPath: p?.photo_path ?? null, photoUrl: null,
    dependencia: (DEPENDENCIAS as Record<string, string>)[normalizeRaffleDocument(p?.document_number ?? cedula) ?? ""] ?? "",
  });
  const normal = draws.map((d) => { const p = porId.get(d.participant_id); return fila("Principal", p, p?.document_number ?? "", d.created_at); });
  const cadetes = (cad?.draws ?? []).map((d) => fila("Cadetes", porCedula.get(d.cedula), d.cedula, d.at));
  const todos = [...normal, ...cadetes].sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora)).map((g, i) => ({ ...g, orden: i + 1 }));
  // Las correcciones van por el N° de orden de la lista completa: se aplican antes de quitar los anteriores a la limpieza.
  todos.forEach((g) => {
    const c = CORRECCIONES[g.orden];
    if (!c) return;
    if (c.nombre) g.nombre = c.nombre;
    if (c.cedula) { g.cedula = formatCedula(c.cedula); g.numero = null; } // el N° de rifa era de la otra persona
    if (c.grado) g.grado = c.grado;
    if (c.cedula) g.dependencia = (DEPENDENCIAS as Record<string, string>)[normalizeRaffleDocument(c.cedula) ?? ""] ?? "";
    if (c.dependencia) g.dependencia = c.dependencia;
    if (c.foto) g.photoUrl = c.foto;
  });
  const soloNombres: Ganador[] = (nom?.draws ?? []).map((d) => ({
    orden: 0, ruleta: "Solo nombres", nombre: d.nombre, cedula: "", grado: "", numero: null, hora: d.at,
    photoPath: null, photoUrl: null, dependencia: "",
  }));
  // Solo los ganadores desde la última limpieza de la lista, numerados otra vez desde 1.
  const ganadores = [...todos, ...soloNombres]
    .filter((g) => despuesDelCorte(corte, g.hora))
    .sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora))
    .map((g, i) => ({ ...g, orden: i + 1 }));
  if (conFotos) {
    const urls = await signPhotos(ganadores.map((g) => g.photoPath).filter((p): p is string => !!p), 12 * 60 * 60);
    ganadores.forEach((g) => { if (!g.photoUrl) g.photoUrl = g.photoPath ? urls.get(g.photoPath) ?? null : null; }); // la foto corregida se respeta
  }
  return { rifa: raffle.name, ganadores };
}

// Hora de Venezuela (UTC-4).
export const horaVe = (iso: string) => new Date(iso).toLocaleString("es-VE", { timeZone: "America/Caracas", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
