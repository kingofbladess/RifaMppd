// Módulo "Solo nombres": lista independiente que solo guarda nombres (sin cédula, foto ni grado).
// Probabilidad igual para todos. Sin "server-only" para poder usarse en el cliente, servidor y pruebas.

export type NombreItem = { id: string; nombre: string };
export const MAX_NOMBRES = 5000;

const PREFIX = "nom-";
export const esNombreId = (id: string) => id.startsWith(PREFIX);

export function claveNombre(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function limpiarNombre(texto: unknown): string {
  const s = String(texto ?? "");
  return s
    .replace(/^\s*\d+\s*[.):\-]\s+/, "")
    .replace(/^\s*\d+\t+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

// Hash determinista de 64 bits en JS puro (compatible con navegador y Node).
export function nombreId(nombre: string): string {
  const key = claveNombre(nombre);
  let h1 = 0xdeadbeef ^ key.length;
  let h2 = 0x41c6ce57 ^ key.length;
  for (let i = 0; i < key.length; i++) {
    const ch = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return PREFIX + (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

export function parsearNombresTexto(texto: string): { items: NombreItem[]; duplicados: number; invalidas: number } {
  const items: NombreItem[] = [];
  const vistos = new Set<string>();
  let duplicados = 0;
  let invalidas = 0;
  for (const linea of texto.split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const nombre = limpiarNombre(linea);
    if (nombre.length < 2) {
      invalidas++;
      continue;
    }
    const clave = claveNombre(nombre);
    if (vistos.has(clave)) {
      duplicados++;
      continue;
    }
    vistos.add(clave);
    items.push({ id: nombreId(nombre), nombre });
  }
  return { items, duplicados, invalidas };
}

export function detectarColumnaNombre(rows: unknown[][]): { columna: number; encabezado: boolean; inicio: number } {
  const plano = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const h = (rows[r] ?? []).map(plano);
    const col = h.findIndex((c) => /nombre|apellido|participante|persona|integrante/i.test(c));
    if (col >= 0) return { columna: col, encabezado: true, inicio: r };
  }
  const first = rows[0] ?? [];
  const c0 = String(first[0] ?? "").trim();
  const c1 = String(first[1] ?? "").trim();
  if (/^\d{1,5}[.)]?$/.test(c0) && c1.length >= 2 && !/^\d+$/.test(c1)) {
    return { columna: 1, encabezado: false, inicio: 0 };
  }
  return { columna: 0, encabezado: false, inicio: 0 };
}

export function revisarNombresFilas(rows: unknown[][], columna: number, encabezado: boolean): {
  items: NombreItem[];
  invalidas: number[];
  repetidos: number;
} {
  const items: NombreItem[] = [];
  const vistos = new Set<string>();
  const invalidas: number[] = [];
  let repetidos = 0;
  rows.slice(encabezado ? 1 : 0).forEach((row, i) => {
    if (!row || !row.some((cell) => String(cell ?? "").trim())) return;
    const fila = i + (encabezado ? 2 : 1);
    const nombre = limpiarNombre(row[columna]);
    if (nombre.length < 2) {
      invalidas.push(fila);
      return;
    }
    const clave = claveNombre(nombre);
    if (vistos.has(clave)) {
      repetidos++;
      return;
    }
    vistos.add(clave);
    items.push({ id: nombreId(nombre), nombre });
  });
  return { items, invalidas, repetidos };
}

export function validarNombres(input: unknown): NombreItem[] {
  if (!Array.isArray(input) || !input.length) throw new Error("La lista de nombres está vacía");
  if (input.length > MAX_NOMBRES) throw new Error(`La lista admite hasta ${MAX_NOMBRES} nombres`);
  const out: NombreItem[] = [];
  const vistos = new Set<string>();
  input.forEach((entry, i) => {
    const raw = typeof entry === "string"
      ? entry
      : entry && typeof entry === "object"
        ? (entry as Record<string, unknown>).nombre
        : "";
    const nombre = limpiarNombre(raw);
    if (nombre.length < 2) throw new Error(`Nombre inválido en la posición ${i + 1}`);
    const clave = claveNombre(nombre);
    if (vistos.has(clave)) return;
    vistos.add(clave);
    out.push({ id: nombreId(nombre), nombre });
  });
  if (!out.length) throw new Error("La lista de nombres está vacía");
  return out;
}

export function combinarNombres(existentes: NombreItem[], nuevos: NombreItem[]): {
  lista: NombreItem[];
  agregados: number;
  repetidos: number;
} {
  const vistos = new Set(existentes.map((item) => claveNombre(item.nombre)));
  const lista = [...existentes];
  let agregados = 0;
  let repetidos = 0;
  for (const item of nuevos) {
    const nombre = limpiarNombre(item.nombre);
    if (nombre.length < 2) continue;
    const clave = claveNombre(nombre);
    if (vistos.has(clave)) {
      repetidos++;
      continue;
    }
    vistos.add(clave);
    lista.push({ id: nombreId(nombre), nombre });
    agregados++;
  }
  if (lista.length > MAX_NOMBRES) throw new Error(`La lista admite hasta ${MAX_NOMBRES} nombres`);
  return { lista, agregados, repetidos };
}

// Ganador con probabilidad igual para todos. `azar(n)` devuelve un entero 0..n-1 (randomInt de crypto en el servidor).
export function elegirNombre<T>(pool: T[], azar: (n: number) => number): T | null {
  return pool.length ? pool[azar(pool.length)] : null;
}
