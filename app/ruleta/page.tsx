import DbError from "@/components/DbError";
import Wheel, { type WheelParticipant } from "@/components/Wheel";
import Snow from "@/components/Snow";
import PresenterControls from "@/components/PresenterControls";
import HiddenLogout from "@/components/HiddenLogout";
import { getActiveRaffle } from "@/lib/participants";
import { getSession } from "@/lib/auth";
import { readModo, getCadetWheel, ruletaVisible, ganadoresCadetes } from "@/lib/cadetes-store";
import { getNombresWheel } from "@/lib/nombres-store";
import { readWheelState } from "@/lib/wheel-state";
import { normalizeWheelSpeed } from "@/lib/wheel-speed";

export const dynamic = "force-dynamic";

async function RuletaPageContent({ espejo }: { espejo: boolean }) {
  const [raffle, modo, session, wheelState] = await Promise.all([
    getActiveRaffle(),
    readModo(),
    getSession(),
    readWheelState().catch(() => null),
  ]);
  const initialSpeed = normalizeWheelSpeed(wheelState?.speed);
  const isNombresRole = session?.role === "nombres";
  const isRuletaRole = session?.role === "ruleta";
  // La TV es un espejo: muestra en vivo lo que se gira desde otra pantalla. Un admin puede verlo con ?espejo=1.
  const mirror = session?.role === "tv" || espejo;

  // El rol "ruleta" solo opera la ruleta principal cuando está activa.
  if (isRuletaRole && modo !== "normal") {
    return (
      <div className="xmas-page">
        <Snow />
        <div className="garland" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => <i key={i} className={`b${i % 4}`} style={{ animationDelay: `${(i % 4) * .25}s` }} />)}
        </div>
        <main className="container wide">
          <div className="topbar">
            <div className="xmas-brand">
              <img className="xmas-logo" src="/escudo.png" alt="Escudo" />
              <div><h1 className="xmas-title">{raffle?.name ?? "Ruleta"}</h1></div>
            </div>
            <div className="topbar-tools">
              <form method="post" action="/api/logout"><button className="btn secondary xmas-ghost">Salir</button></form>
            </div>
          </div>
          <div className="xmas-card xmas-empty">
            <p style={{ margin: "0 0 12px" }}>La <strong>ruleta principal</strong> no está activa en este momento.</p>
            <p className="small" style={{ color: "rgba(255,248,236,.75)", margin: 0 }}>Pide al administrador que la active desde el panel.</p>
          </div>
        </main>
      </div>
    );
  }

  // El rol "nombres" nunca ve participantes ni ganadores de las otras ruletas.
  if (isNombresRole && modo !== "nombres") {
    return (
      <div className="xmas-page">
        <Snow />
        <div className="garland" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => <i key={i} className={`b${i % 4}`} style={{ animationDelay: `${(i % 4) * .25}s` }} />)}
        </div>
        <main className="container wide">
          <div className="topbar">
            <div className="xmas-brand">
              <img className="xmas-logo" src="/escudo.png" alt="Escudo" />
              <div><h1 className="xmas-title">{raffle?.name ?? "Ruleta"}</h1></div>
            </div>
            <div className="topbar-tools">
              <form method="post" action="/api/logout"><button className="btn secondary xmas-ghost">Salir</button></form>
            </div>
          </div>
          <div className="xmas-card xmas-empty">
            <p style={{ margin: "0 0 12px" }}>El módulo <strong>Solo nombres</strong> no está activo en este momento.</p>
            <p className="small" style={{ color: "rgba(255,248,236,.75)", margin: 0 }}>Pide al administrador que lo active desde el panel.</p>
          </div>
        </main>
      </div>
    );
  }

  // La ruleta se ve igual en los dos modos: pasan todos los inscritos que no han ganado (ver ruletaVisible).
  // Solo cambia quién puede ganar: en modo cadetes, solo un cadete de la lista; en el normal, los de la lista de la rifa.
  // drawIds: todos los sorteos guardados, para que la TV no se recargue sin parar (ver getCadetWheel). La lista de
  // ganadores (winners, otherWinners) solo trae los de después de la última limpieza (ver lib/ganadores-corte.ts).
  // otherWinners: los ganadores de la otra ruleta, que también salen en la lista de ganadores (solo se muestran).
  const { participants, winners, drawIds, otherWinners }: { participants: WheelParticipant[]; winners: WheelParticipant[]; drawIds?: string[]; otherWinners: WheelParticipant[] } =
    modo === "nombres"
      ? await getNombresWheel()
      : modo === "cadetes"
        ? await getCadetWheel(raffle?.id ?? null)
        : await Promise.all([ruletaVisible(), ganadoresCadetes(raffle?.id ?? null)]).then(([w, otherWinners]) => ({ ...w, otherWinners }));
  const digits = String(raffle?.number_max ?? 9999).length;
  const canManage = (session?.role === "admin" || (isNombresRole && modo === "nombres") || (isRuletaRole && modo === "normal")) && !mirror;
  return (
    <div className={`xmas-page${mirror ? " is-mirror" : ""}`}>
      <Snow />
      <div className="garland" aria-hidden="true">
        {Array.from({ length: 24 }, (_, i) => <i key={i} className={`b${i % 4}`} style={{ animationDelay: `${(i % 4) * .25}s` }} />)}
      </div>
      <main className="container wide">
        <div className="topbar">
          <div className="xmas-brand">
            <img className="xmas-logo" src="/escudo.png" alt="Escudo" />
            <div>
              {/* Mismo título en los dos modos: el público no debe notar que es la ruleta de cadetes. */}
              <h1 className="xmas-title">{raffle?.name ?? "Ruleta"}</h1>
            </div>
          </div>
          <div className="topbar-tools">
            <PresenterControls />
            {mirror
              ? <form method="post" action="/api/logout"><button className="btn secondary xmas-ghost">Salir</button></form>
              : isNombresRole
                ? <>
                    <a className="btn secondary xmas-ghost" href="/admin/ganadores">🏆 Ganadores</a>
                    <a className="btn secondary xmas-ghost" href="/admin/nombres">📋 Lista</a>
                    <form method="post" action="/api/logout"><button className="btn secondary xmas-ghost">Salir</button></form>
                  </>
                : isRuletaRole
                  ? <>
                      <a className="btn secondary xmas-ghost" href="/admin/ganadores">🏆 Ganadores</a>
                      <form method="post" action="/api/logout"><button className="btn secondary xmas-ghost">Salir</button></form>
                    </>
                  : <a className="btn secondary xmas-ghost" href="/admin">Panel</a>}
          </div>
        </div>
        <Wheel participants={participants} pastWinners={winners} digits={digits} canManage={canManage} mirror={mirror} modo={modo} drawIds={drawIds} otherWinners={otherWinners} initialSpeed={initialSpeed} />
      </main>
      {mirror && <HiddenLogout />}
    </div>
  );
}

export default async function RuletaPage({ searchParams }: { searchParams: Promise<{ espejo?: string }> }) {
  try {
    return await RuletaPageContent({ espejo: (await searchParams).espejo === "1" });
  } catch (e) {
    console.error("RuletaPage", e);
    return <DbError error={e} />;
  }
}
