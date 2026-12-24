"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseRaffleCsv } from "@/lib/raffle-import";
import {
  claveNombre,
  detectarColumnaNombre,
  parsearNombresTexto,
  revisarNombresFilas,
  type NombreItem,
} from "@/lib/nombres";
import type { Modo } from "@/lib/cadetes";
import type { EventoAuditoria } from "@/lib/nombres-store";

type DrawItem = { id: string; nombre: string; at: string };
type Sheet = { sheet: string; data: unknown[][] };

const MODO_LABEL: Record<Modo, string> = {
  normal: "Normal",
  cadetes: "Cadetes",
  nombres: "Solo nombres",
};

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

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const fechaVe = (iso: string) =>
  new Date(iso).toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

export default function NombresManager({
  isAdmin,
  initialModo,
  initialNombres,
  initialDraws,
  initialAuditoria,
  updatedBy,
  updatedAt,
  hasCadetes,
  loadError,
}: {
  isAdmin: boolean;
  initialModo: Modo;
  initialNombres: NombreItem[];
  initialDraws: DrawItem[];
  initialAuditoria: EventoAuditoria[];
  updatedBy: string | null;
  updatedAt: string | null;
  hasCadetes: boolean;
  loadError: string;
}) {
  const router = useRouter();
  const [modo, setModo] = useState<Modo>(initialModo);
  const [nombres, setNombres] = useState<NombreItem[]>(initialNombres);
  const [draws, setDraws] = useState<DrawItem[]>(initialDraws);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(loadError);
  const [notice, setNotice] = useState("");

  // Agregar uno / varios (solo admin)
  const [singleName, setSingleName] = useState("");
  const [bulkText, setBulkText] = useState("");

  // Importador Excel / CSV (solo admin)
  const [showImport, setShowImport] = useState(false);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheet, setSheet] = useState(0);
  const [inicio, setInicio] = useState(0);
  const [columna, setColumna] = useState(0);
  const [header, setHeader] = useState(true);
  const [fileLoading, setFileLoading] = useState(false);
  const fileSeq = useRef(0);

  // Filtro y búsqueda
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "winner">("all");

  const wonIds = useMemo(() => new Set(draws.map((d) => d.id)), [draws]);
  const wonCount = useMemo(() => nombres.filter((n) => wonIds.has(n.id)).length, [nombres, wonIds]);
  const availableCount = nombres.length - wonCount;

  const existingKeys = useMemo(() => new Set(nombres.map((n) => claveNombre(n.nombre))), [nombres]);

  const bulkPreview = useMemo(() => {
    const parsed = parsearNombresTexto(bulkText);
    const yaEnLista = parsed.items.filter((i) => existingKeys.has(claveNombre(i.nombre))).length;
    return { ...parsed, yaEnLista, nuevos: parsed.items.length - yaEnLista };
  }, [bulkText, existingKeys]);

  const rows = useMemo(() => sheets[sheet]?.data.slice(inicio), [sheets, sheet, inicio]);
  const fileReview = useMemo(
    () => (rows ? revisarNombresFilas(rows, columna, header) : null),
    [rows, columna, header],
  );
  const maxColumns = rows ? Math.max(0, ...rows.slice(0, 100).map((r) => r.length)) : 0;

  const filtered = useMemo(() => {
    const q = plano(query.trim());
    return nombres
      .map((item, idx) => ({ ...item, pos: idx + 1, won: wonIds.has(item.id) }))
      .filter((item) => {
        if (filter === "active" && item.won) return false;
        if (filter === "winner" && !item.won) return false;
        return !q || plano(item.nombre).includes(q);
      });
  }, [nombres, wonIds, query, filter]);

  async function changeMode(next: Modo) {
    if (!isAdmin || busy || next === modo) return;
    setBusy(`modo:${next}`);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/nombres/modo", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ modo: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo cambiar el modo.");
      setModo(next);
      setNotice(
        next === "nombres"
          ? "Ruleta solo nombres activada. La TV se actualiza sola en unos segundos."
          : `Modo cambiado a "${MODO_LABEL[next]}". La TV se actualiza sola en unos segundos.`,
      );
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function callNombres(payload: Record<string, unknown>, busyKey: string, okMsg: (data: Record<string, unknown>) => string) {
    setBusy(busyKey);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/nombres", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(String(data.error ?? "No se pudo completar la acción."));
      if (Array.isArray(data.nombres)) setNombres(data.nombres as NombreItem[]);
      if (data.modo === "normal" || data.modo === "cadetes" || data.modo === "nombres") setModo(data.modo);
      setNotice(okMsg(data));
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function addSingle(e: React.FormEvent) {
    e.preventDefault();
    const val = singleName.trim();
    if (!val || busy) return;
    const ok = await callNombres(
      { action: "agregar", texto: val },
      "single",
      (d) => (Number(d.agregados) > 0 ? `Se agregó "${val}" a la lista.` : "Ese nombre ya estaba en la lista."),
    );
    if (ok) setSingleName("");
  }

  async function addBulk() {
    if (!bulkPreview.items.length || busy) return;
    const ok = await callNombres(
      { action: "agregar", texto: bulkText },
      "bulk",
      (d) => {
        const a = Number(d.agregados ?? 0);
        const r = Number(d.repetidos ?? 0);
        return `Lista actualizada: ${a} nuevo${a === 1 ? "" : "s"}${r ? ` · ${r} repetido${r === 1 ? "" : "s"} omitido${r === 1 ? "" : "s"}` : ""}.`;
      },
    );
    if (ok) setBulkText("");
  }

  function chooseSheet(index: number, data = sheets) {
    setSheet(index);
    const det = detectarColumnaNombre(data[index]?.data ?? []);
    setInicio(det.inicio);
    setColumna(det.columna);
    setHeader(det.encabezado);
  }

  async function importFile(file?: File) {
    if (!file) return;
    const id = ++fileSeq.current;
    setError("");
    setFileLoading(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("El archivo supera 5 MB.");
      let result: Sheet[];
      if (/\.csv$/i.test(file.name)) result = [{ sheet: file.name, data: parseRaffleCsv(await file.text()) }];
      else if (/\.xlsx$/i.test(file.name)) {
        const { default: readExcel } = await import("read-excel-file/browser");
        result = await readExcel(file);
      } else {
        throw new Error("Usa Excel .xlsx o CSV. Si tienes .xls, guárdalo como .xlsx primero.");
      }
      if (!result.length || !result.some((s) => s.data.length)) throw new Error("El archivo está vacío.");
      if (fileSeq.current !== id) return;
      setSheets(result);
      chooseSheet(0, result);
    } catch (e) {
      if (fileSeq.current === id) setError((e as Error).message);
    } finally {
      if (fileSeq.current === id) setFileLoading(false);
    }
  }

  async function saveFromFile(replace: boolean) {
    if (!fileReview?.items.length || busy) return;
    if (replace && !confirm(`¿Reemplazar toda la lista actual por los ${fileReview.items.length} nombres del archivo?`)) return;
    const ok = await callNombres(
      { action: replace ? "reemplazar" : "agregar", nombres: fileReview.items.map((i) => i.nombre) },
      replace ? "file-replace" : "file-add",
      (d) =>
        replace
          ? `Lista reemplazada: ${Number(d.total ?? 0)} nombres cargados.`
          : `Archivo importado: ${Number(d.agregados ?? 0)} nuevos · ${Number(d.repetidos ?? 0)} repetidos omitidos.`,
    );
    if (ok) {
      setSheets([]);
      setShowImport(false);
    }
  }

  async function removeOne(item: NombreItem) {
    if (busy || !confirm(`¿Quitar a "${item.nombre}" de la lista?`)) return;
    await callNombres(
      { action: "quitar", id: item.id },
      `del:${item.id}`,
      (d) =>
        d.total === 0
          ? `Se quitó "${item.nombre}". La lista quedó vacía y se volvió al modo normal.`
          : `Se quitó "${item.nombre}" de la lista.`,
    );
  }

  async function clearList() {
    if (busy || !nombres.length) return;
    if (!confirm(`¿Vaciar los ${nombres.length} nombres de la lista? Si la ruleta solo nombres está activa, volverá al modo normal.`)) return;
    await callNombres({ action: "limpiar" }, "clear", () => "Lista vaciada correctamente.");
  }

  async function resetWinners() {
    if (busy || !draws.length) return;
    if (!confirm("¿Reiniciar todos los ganadores de Solo nombres? Todos volverán a la ruleta.")) return;
    const ok = await callNombres(
      { action: "reiniciar-ganadores" },
      "reset",
      () => "Ganadores reiniciados. Todos los nombres vuelven a estar disponibles.",
    );
    if (ok) setDraws([]);
  }

  return (
    <main className="container wide tema nombres-page">
      <div className="topbar nombres-topbar">
        <div>
          <h1>🏷️ Ruleta solo nombres</h1>
          <p className="sub" style={{ margin: 0 }}>
            {isAdmin
              ? "Agrega únicamente nombres. Al activarla, la ruleta y la TV mostrarán solo estos nombres sin foto ni cédula."
              : "Consulta la lista, gira la ruleta y gestiona ganadores. Todas tus acciones quedan registradas."}
          </p>
        </div>
        <div className="topbar-actions nombres-top-actions">
          {isAdmin ? (
            <a className="btn secondary" href="/admin">← Volver al panel</a>
          ) : (
            <>
              <a className="btn" href="/ruleta">🎡 Ir a la ruleta</a>
              <form method="post" action="/api/logout">
                <button className="btn secondary">Salir</button>
              </form>
            </>
          )}
        </div>
      </div>

      {!isAdmin && (
        <div className="card warn-card small">
          🔒 <strong>Modo operador:</strong> puedes ver la lista, girar la ruleta y quitar o reiniciar ganadores. Solo el administrador puede agregar o eliminar personas de la lista. Todas tus acciones quedan registradas.
        </div>
      )}

      {error && <p className="error" role="alert" style={{ marginBottom: 14 }}>{error}</p>}
      {notice && <div className="card nombres-notice" role="status">✓ {notice}</div>}

      <section className="card nombres-mode-card">
        <div className="nombres-mode-head">
          <div>
            <div className="nombres-eyebrow">{isAdmin ? "CONTROL DE MODO" : "ESTADO ACTUAL"}</div>
            <h2 className="nombres-mode-title">
              Modo actual: {MODO_LABEL[modo]}
              {modo === "nombres" && <span className="badge on">Activo en ruleta y TV</span>}
            </h2>
          </div>
          {updatedBy && updatedAt && (
            <span className="small">
              Actualizado por {updatedBy} · {new Date(updatedAt).toLocaleString("es-VE", { timeZone: "America/Caracas" })}
            </span>
          )}
        </div>

        <div className="nombres-stats">
          <div className="nombres-stat">
            <strong>{nombres.length}</strong>
            <span>en la lista</span>
          </div>
          <div className="nombres-stat is-won">
            <strong>{wonCount}</strong>
            <span>ya ganaron</span>
          </div>
          <div className="nombres-stat is-avail">
            <strong>{availableCount}</strong>
            <span>disponibles</span>
          </div>
        </div>

        <div className="nombres-mode-actions">
          {isAdmin && (
            <div className="nombres-seg" role="group" aria-label="Modo activo de la ruleta">
              {(["normal", "cadetes", "nombres"] as Modo[]).map((m) => {
                const disabled = !!busy || (m === "cadetes" && !hasCadetes) || (m === "nombres" && !nombres.length);
                const active = modo === m;
                return (
                  <button
                    key={m}
                    type="button"
                    className={active ? "active" : undefined}
                    aria-pressed={active}
                    disabled={disabled}
                    title={
                      m === "cadetes" && !hasCadetes
                        ? "Carga primero la lista de cadetes"
                        : m === "nombres" && !nombres.length
                          ? "Agrega al menos un nombre primero"
                          : `Activar modo ${MODO_LABEL[m]}`
                    }
                    onClick={() => void changeMode(m)}
                  >
                    {busy === `modo:${m}` ? <span className="spinner" /> : MODO_LABEL[m]}
                  </button>
                );
              })}
            </div>
          )}
          <a className="btn secondary" href="/ruleta">🎡 Abrir ruleta</a>
          {draws.length > 0 && (
            <>
              <a className="btn secondary" href="/admin/ganadores">🏆 Informe / PDF</a>
              <a className="btn secondary" href="/api/admin/nombres/ganadores">⬇️ Ganadores Excel</a>
              {(isAdmin || modo === "nombres") && (
                <button
                  type="button"
                  className="btn secondary danger"
                  disabled={!!busy}
                  onClick={() => void resetWinners()}
                >
                  {busy === "reset" ? <><span className="spinner" /> Reiniciando…</> : "Reiniciar ganadores"}
                </button>
              )}
            </>
          )}
        </div>
        <p className="small" style={{ margin: "10px 0 0" }}>
          Esta ruleta y sus ganadores son completamente independientes de la ruleta normal y de cadetes.
        </p>
      </section>

      <div className={`nombres-grid${isAdmin ? "" : " is-readonly"}`}>
        {isAdmin && (
          <section className="card nombres-panel">
            <h2>Agregar nombres</h2>

            <form className="nombres-add-one" onSubmit={(e) => void addSingle(e)}>
              <label htmlFor="single-name">Agregar un nombre</label>
              <div className="nombres-add-row">
                <input
                  id="single-name"
                  value={singleName}
                  onChange={(e) => setSingleName(e.target.value)}
                  placeholder="Ej. María Fernanda Rodríguez"
                  maxLength={120}
                  disabled={!!busy}
                />
                <button className="btn" type="submit" disabled={!!busy || singleName.trim().length < 2}>
                  {busy === "single" ? <span className="spinner" /> : "+ Agregar"}
                </button>
              </div>
            </form>

            <div className="nombres-bulk">
              <label htmlFor="bulk-names">Pegar varios nombres (uno por línea)</label>
              <textarea
                id="bulk-names"
                rows={7}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"Carlos Eduardo Méndez\nAna Lucía Gómez\nLuis Alberto Torres"}
                disabled={!!busy}
              />
              {bulkText.trim() && (
                <p className="small" style={{ margin: "6px 0 0" }}>
                  {bulkPreview.nuevos} nuevo{bulkPreview.nuevos === 1 ? "" : "s"}
                  {bulkPreview.duplicados > 0 ? ` · ${bulkPreview.duplicados} repetido${bulkPreview.duplicados === 1 ? "" : "s"} en el texto` : ""}
                  {bulkPreview.yaEnLista > 0 ? ` · ${bulkPreview.yaEnLista} ya en la lista` : ""}
                  {bulkPreview.invalidas > 0 ? ` · ${bulkPreview.invalidas} inválida${bulkPreview.invalidas === 1 ? "" : "s"}` : ""}
                </p>
              )}
              <div className="nombres-bulk-actions">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setShowImport((v) => !v)}
                >
                  {showImport ? "✕ Cerrar importador" : "📂 Importar Excel / CSV"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!busy || bulkPreview.items.length === 0}
                  onClick={() => void addBulk()}
                >
                  {busy === "bulk" ? <><span className="spinner" /> Agregando…</> : "Agregar a la lista"}
                </button>
              </div>
            </div>

            {showImport && (
              <div className="nombres-import">
                <label htmlFor="nombres-file">Archivo Excel (.xlsx) o CSV</label>
                <input
                  id="nombres-file"
                  type="file"
                  accept=".xlsx,.csv"
                  disabled={fileLoading || !!busy}
                  onChange={(e) => void importFile(e.target.files?.[0])}
                />
                {fileLoading && <p className="small" role="status">Leyendo archivo…</p>}
                {rows && fileReview && (
                  <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                    {sheets.length > 1 && (
                      <div>
                        <label htmlFor="nom-sheet">Hoja</label>
                        <select id="nom-sheet" value={sheet} onChange={(e) => chooseSheet(Number(e.target.value))}>
                          {sheets.map((s, i) => <option key={i} value={i}>{s.sheet}</option>)}
                        </select>
                      </div>
                    )}
                    <label style={{ display: "flex", gap: 8, alignItems: "center", margin: 0 }}>
                      <input type="checkbox" style={{ width: "auto" }} checked={header} onChange={(e) => setHeader(e.target.checked)} />
                      La primera fila contiene encabezados
                    </label>
                    <div>
                      <label htmlFor="nom-col">Columna de nombre</label>
                      <select id="nom-col" value={columna} onChange={(e) => setColumna(Number(e.target.value))}>
                        {Array.from({ length: maxColumns }, (_, i) => (
                          <option key={i} value={i}>
                            Columna {i + 1}{header && rows[0] ? ` · ${String(rows[0][i] ?? "")}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="small" style={{ margin: 0 }}>
                      <strong>{fileReview.items.length}</strong> nombres válidos · {fileReview.repetidos} repetidos · {fileReview.invalidas.length} inválidos.
                    </p>
                    {fileReview.items.length > 0 && (
                      <p className="small" style={{ margin: 0 }}>
                        Vista previa: {fileReview.items.slice(0, 6).map((i) => i.nombre).join(", ")}
                        {fileReview.items.length > 6 ? "…" : ""}
                      </p>
                    )}
                    <div className="nombres-bulk-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={!!busy || !fileReview.items.length}
                        onClick={() => void saveFromFile(false)}
                      >
                        {busy === "file-add" ? <><span className="spinner" /> Sumando…</> : "Sumar a la lista"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary danger"
                        disabled={!!busy || !fileReview.items.length}
                        onClick={() => void saveFromFile(true)}
                      >
                        {busy === "file-replace" ? <><span className="spinner" /> Reemplazando…</> : "Reemplazar lista"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <section className="card nombres-panel">
          <div className="nombres-list-head">
            <h2>Lista guardada ({nombres.length})</h2>
            {isAdmin && nombres.length > 0 && (
              <button
                type="button"
                className="link nombres-clear"
                disabled={!!busy}
                onClick={() => void clearList()}
              >
                {busy === "clear" ? <><span className="spinner" /> Limpiando…</> : "Limpiar lista"}
              </button>
            )}
          </div>

          <div className="nombres-tools">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar nombre..."
              aria-label="Buscar nombre"
            />
            <div className="nombres-filters" role="group" aria-label="Filtrar por estado">
              {([
                ["all", `Todos (${nombres.length})`],
                ["active", `En ruleta (${availableCount})`],
                ["winner", `Ganaron (${wonCount})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`chip-btn${filter === id ? " active" : ""}`}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap nombres-table-wrap">
            <table className="list-module-table nombres-table">
              <thead>
                <tr>
                  <th className="col-pos" style={{ width: 46 }}>#</th>
                  <th>Nombre</th>
                  <th>Estado</th>
                  {isAdmin && <th style={{ width: 88 }}></th>}
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 300).map((item) => (
                  <tr key={item.id}>
                    <td className="small col-pos">{item.pos}</td>
                    <td className="nombres-cell-name">{item.nombre}</td>
                    <td className="col-status">
                      {item.won
                        ? <span className="badge gold">🏆 Ya ganó</span>
                        : <span className="badge on">En la ruleta</span>}
                    </td>
                    {isAdmin && (
                      <td className="col-act" style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn secondary danger"
                          disabled={!!busy}
                          onClick={() => void removeOne(item)}
                        >
                          {busy === `del:${item.id}` ? <span className="spinner" /> : "Quitar"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {!filtered.length && (
                  <tr>
                    <td colSpan={isAdmin ? 4 : 3} className="small">
                      {nombres.length ? "No hay nombres que coincidan con la búsqueda." : "Aún no hay nombres agregados."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 300 && (
            <p className="small" style={{ margin: "8px 0 0" }}>Mostrando los primeros 300; usa el buscador para ubicar a alguien.</p>
          )}
        </section>
      </div>

      {isAdmin && (
        <section className="card nombres-audit-card">
          <div className="nombres-list-head" style={{ flexWrap: "wrap" }}>
            <div>
              <h2 style={{ margin: 0 }}>📋 Registro de actividad (auditoría)</h2>
              <p className="small" style={{ margin: "4px 0 0" }}>
                Historial de sorteos, ganadores eliminados y cambios de lista (últimos {initialAuditoria.length} eventos).
              </p>
            </div>
            {initialAuditoria.length > 0 && (
              <a className="btn secondary" href="/api/admin/nombres/auditoria">⬇️ Descargar auditoría (Excel)</a>
            )}
          </div>

          <div className="table-wrap audit-table-wrap">
            <table className="list-module-table audit-table">
              <thead>
                <tr>
                  <th>Fecha / hora</th>
                  <th>Usuario</th>
                  <th>Acción</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {initialAuditoria.slice(0, 100).map((ev, i) => (
                  <tr key={`${ev.at}-${i}`}>
                    <td className="small nowrap audit-at">{fechaVe(ev.at)}</td>
                    <td className="audit-user">
                      <strong>{ev.usuario}</strong>{" "}
                      <span className={`badge${ev.rol === "admin" ? " on" : " warn"}`}>
                        {ev.rol === "admin" ? "Admin" : "Operador"}
                      </span>
                    </td>
                    <td className="audit-action">
                      <span className="badge">{ACCION_LABEL[ev.accion] ?? ev.accion}</span>
                    </td>
                    <td className="audit-detail">{ev.detalle}</td>
                  </tr>
                ))}
                {!initialAuditoria.length && (
                  <tr>
                    <td colSpan={4} className="small">Todavía no hay actividad registrada.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {initialAuditoria.length > 100 && (
            <p className="small" style={{ margin: "8px 0 0" }}>Mostrando los 100 más recientes. Descarga el Excel para ver el historial completo.</p>
          )}
        </section>
      )}
    </main>
  );
}
