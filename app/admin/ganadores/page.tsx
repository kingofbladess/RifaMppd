import { getSession } from "@/lib/auth";
import { informeGanadores, informeSoloNombres, horaVe, type Ganador } from "@/lib/ganadores";
import { isSessionUserActive } from "@/lib/nombres-users";
import PrintButton from "@/components/PrintButton";
import LimpiarGanadores from "@/components/LimpiarGanadores";

export const dynamic = "force-dynamic";

// Informe imprimible de los ganadores de todas las ruletas. El rol "nombres" solo ve sus propios ganadores.
export default async function GanadoresPage({ searchParams }: { searchParams: Promise<{ limpia?: string }> }) {
  const session = await getSession();
  const isAdmin = session?.role === "admin";
  const isNombres = session?.role === "nombres" && (await isSessionUserActive(session));
  const isRuleta = session?.role === "ruleta" && (await isSessionUserActive(session));
  if (!session || (!isAdmin && !isNombres && !isRuleta)) return <main className="container tema">No autorizado</main>;

  const { limpia } = await searchParams;
  let data: Awaited<ReturnType<typeof informeGanadores>> = { rifa: "", ganadores: [] }, error = "";
  try {
    if (isAdmin) data = await informeGanadores(true);
    else if (isRuleta) {
      const full = await informeGanadores(true);
      data = { rifa: full.rifa, ganadores: full.ganadores.filter((g) => g.ruleta === "Principal") };
    } else data = await informeSoloNombres();
  } catch (e) {
    error = (e as Error).message;
  }

  const principal = data.ganadores.filter((g) => g.ruleta === "Principal");
  const cadetes = data.ganadores.filter((g) => g.ruleta === "Cadetes");
  const soloNombres = data.ganadores.filter((g) => g.ruleta === "Solo nombres");
  const hoy = new Date().toLocaleDateString("es-VE", { timeZone: "America/Caracas", day: "numeric", month: "long", year: "numeric" });

  const tarjetas = (lista: Ganador[]) => (
    <div className="inf-grid">
      {lista.map((g) => (
        <div className="inf-card" key={`${g.ruleta}-${g.orden}`}>
          <div className="inf-n">{g.orden}</div>
          {g.photoUrl ? <img src={g.photoUrl} alt="" className="inf-foto" /> : <div className="inf-foto inf-sin">Sin foto</div>}
          <div className="inf-nombre">{g.nombre}</div>
          <div className="inf-dato">C.I. {g.cedula}</div>
          <div className="inf-dato"><b>{g.grado}</b></div>
          {g.dependencia && <div className="inf-dato inf-dep">{g.dependencia}</div>}
          <div className="inf-hora">{horaVe(g.hora)}</div>
        </div>
      ))}
    </div>
  );

  const tarjetasNombres = (lista: Ganador[]) => (
    <div className="inf-grid inf-grid-nom">
      {lista.map((g, i) => (
        <div className="inf-card inf-nom" key={`${g.ruleta}-${g.orden}-${i}`}>
          <div className="inf-n">{isAdmin ? g.orden : i + 1}</div>
          <div className="inf-nombre inf-nombre-big">{g.nombre}</div>
          <div className="inf-hora">{horaVe(g.hora)}</div>
        </div>
      ))}
    </div>
  );

  return (
    <main className="container wide tema informe">
      <style>{`
      .informe h1{margin:0}.inf-head{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-start;margin-bottom:12px}
      .inf-tot{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 20px}.inf-tot div{background:#0b2545;color:#fff;border-radius:10px;padding:8px 14px;font-weight:600}
      .inf-sec-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:24px 0 10px;padding-bottom:6px;border-bottom:3px solid #0b2545}
      .inf-sec{margin:0;color:#0b2545}
      .inf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
      .inf-grid-nom{grid-template-columns:repeat(auto-fill,minmax(210px,1fr))}
      .inf-card{position:relative;background:#fff;color:#0b2545;border:1px solid #c9d3e0;border-radius:12px;padding:10px;text-align:center;break-inside:avoid;page-break-inside:avoid}
      .inf-nom{padding:36px 14px 14px;display:flex;flex-direction:column;justify-content:center;gap:4px;min-height:110px}
      .inf-n{position:absolute;top:6px;left:6px;background:#0b2545;color:#fff;border-radius:999px;min-width:26px;height:26px;line-height:26px;font-size:13px;font-weight:700}
      .inf-foto{width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:8px;background:#e8edf3;display:block}
      .inf-sin{display:flex;align-items:center;justify-content:center;color:#7a8799;font-size:13px}
      .inf-nombre{font-weight:700;margin-top:8px;font-size:14px;line-height:1.2}
      .inf-nombre-big{margin-top:0;font-size:16px}
      .inf-dato{font-size:13px;margin-top:2px}.inf-dep{font-size:12px;color:#33445c}.inf-hora{font-size:11px;color:#5d6b7e;margin-top:4px}
      .inf-btn-sm{padding:6px 12px;font-size:.82rem;min-height:0}
      @media print{
        @page{size:A4;margin:12mm}
        body{background:#fff!important}.no-print,.snow,canvas{display:none!important}
        .informe{max-width:none!important;padding:0!important;color:#000}
        .inf-grid{grid-template-columns:repeat(4,1fr);gap:8px}.inf-grid-nom{grid-template-columns:repeat(3,1fr)}.inf-card{padding:6px}.inf-nom{padding:30px 10px 10px;min-height:80px}.inf-nombre{font-size:12px}.inf-nombre-big{font-size:13px}.inf-dato{font-size:11px}
        .inf-tot div,.inf-n{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      }`}</style>
      <div className="inf-head">
        <div>
          <h1>{isAdmin ? "Informe de ganadores" : isRuleta ? "Ganadores · Ruleta principal" : "Ganadores · Solo nombres"}</h1>
          <p style={{ margin: "4px 0 0" }}>{data.rifa}{data.rifa ? " · " : ""}Generado el {hoy}</p>
        </div>
        <div className="no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <PrintButton />
          {isAdmin ? (
            <>
              <a className="btn secondary" href="/api/admin/ganadores">⬇️ Excel (todos)</a>
              <LimpiarGanadores />
              <a className="btn secondary" href="/admin">Volver al panel</a>
            </>
          ) : isRuleta ? (
            <>
              <a className="btn secondary" href="/api/admin/ganadores?modulo=principal">⬇️ Descargar Excel</a>
              <a className="btn secondary" href="/ruleta">🎡 Ir a la ruleta</a>
            </>
          ) : (
            <>
              <a className="btn secondary" href="/api/admin/nombres/ganadores">⬇️ Descargar Excel</a>
              <a className="btn secondary" href="/ruleta">🎡 Ir a la ruleta</a>
              <a className="btn secondary" href="/admin/nombres">📋 Lista</a>
            </>
          )}
        </div>
      </div>

      {isAdmin && limpia === "1" && <p className="no-print">✓ Lista de ganadores limpia. Recarga la pantalla de la TV para que también se vea vacía.</p>}
      {isAdmin && limpia === "error" && <p className="error no-print">No se pudo limpiar la lista. Revisa la conexión e intenta otra vez.</p>}
      {error && <p className="error">No se pudieron cargar los ganadores: {error}</p>}

      {isAdmin ? (
        <div className="inf-tot">
          <div>Total: {data.ganadores.length}</div>
          <div>Principal: {principal.length}</div>
          <div>Cadetes: {cadetes.length}</div>
          <div>Solo nombres: {soloNombres.length}</div>
        </div>
      ) : isRuleta ? (
        <div className="inf-tot">
          <div>Ganadores Ruleta principal: {principal.length}</div>
        </div>
      ) : (
        <div className="inf-tot">
          <div>Ganadores Solo nombres: {soloNombres.length}</div>
        </div>
      )}

      {(isAdmin || isRuleta) && principal.length > 0 && (
        <>
          <div className="inf-sec-head">
            <h2 className="inf-sec">Ruleta principal ({principal.length})</h2>
            <a className="btn secondary inf-btn-sm no-print" href="/api/admin/ganadores?modulo=principal">⬇️ Excel Principal</a>
          </div>
          {tarjetas(principal)}
        </>
      )}

      {isAdmin && cadetes.length > 0 && (
        <>
          <div className="inf-sec-head">
            <h2 className="inf-sec">Ruleta de cadetes ({cadetes.length})</h2>
            <a className="btn secondary inf-btn-sm no-print" href="/api/admin/ganadores?modulo=cadetes">⬇️ Excel Cadetes</a>
          </div>
          {tarjetas(cadetes)}
        </>
      )}

      {soloNombres.length > 0 && (
        <>
          <div className="inf-sec-head">
            <h2 className="inf-sec">Ruleta solo nombres ({soloNombres.length})</h2>
            <a className="btn secondary inf-btn-sm no-print" href="/api/admin/nombres/ganadores">⬇️ Excel Solo nombres</a>
          </div>
          {tarjetasNombres(soloNombres)}
        </>
      )}

      {!error && data.ganadores.length === 0 && <p>Todavía no hay ganadores.</p>}
    </main>
  );
}
