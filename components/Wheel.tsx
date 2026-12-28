"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Fireworks from "./Fireworks";
import WavingFlag from "./WavingFlag";
import { CARD_INTERVAL_MS, prepareSpinPhotos, preloadPhotos, pausePhotoPreload, type PreloadStatus } from "@/lib/spin-photos";
import { DEFAULT_WHEEL_SPEED, normalizeWheelSpeed, wheelSpeedConfig, type WheelSpeedLevel } from "@/lib/wheel-speed";

// cedula: ya formateada (12.345.678); es lo que se muestra en la TV en lugar del número de rifa.
export type WheelParticipant = { id: string; name: string; number: number; cedula: string; rank: string | null; photoUrl: string | null };

// Paleta navideña: rojo, verde, dorado y crema.
const COLORS = ["#c8102e", "#0f7b3f", "#d4a017", "#f4efe1"];
// Texto rojo oscuro sobre las porciones claras (dorado y crema).
const LIGHT = new Set(["#d4a017", "#f4efe1"]);
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const SIZE = 1000;
const TAU = Math.PI * 2;
const SPIN_MS = 6600;     // referencia del perfil de aceleración/frenado
const BULBS = 28;
const KICK: Keyframe[] = [
  { transform: "translateX(-50%) rotate(0)" },
  { transform: "translateX(-50%) rotate(-14deg)", offset: .4 },
  { transform: "translateX(-50%) rotate(0)" },
];
const KICK_TENSE: Keyframe[] = [
  { transform: "translateX(-50%) rotate(0)" },
  { transform: "translateX(-50%) rotate(-22deg)", offset: .45 },
  { transform: "translateX(-50%) rotate(0)" },
];
const WIND_UP = 0.07;      // fracción del giro con el pequeño impulso hacia atrás antes de arrancar
// Debe coincidir con la regla CSS que apila la ruleta y el recuadro (celular vertical)
const STACKED_MQ = "(max-width: 900px) and (max-aspect-ratio: 4/3)";

// Perfil de una ruleta real: empujón rápido (0,3 s) y frenado suave sin arrastrarse al final.
// Se integra numéricamente y se normaliza a 0..1 para caer exacto en el ganador.
const PROFILE = (() => {
  const N = 2000, T = SPIN_MS / 1000, out = new Float64Array(N + 1);
  let acc = 0;
  for (let i = 1; i <= N; i++) {
    const t = (i / N) * T, u = i / N;
    const push = Math.min(1, t / .2), ramp = push * push * (3 - 2 * push);
    acc += ramp * Math.pow(1 - u, 3.2);
    out[i] = acc;
  }
  for (let i = 0; i <= N; i++) out[i] /= acc;
  return out;
})();
// Aro, centro y estrella no cambian nunca: se dibujan una sola vez en lienzos aparte y en cada cuadro solo se copian.
const STAR = 140;
let STATICS: { base: HTMLCanvasElement; hub: HTMLCanvasElement; star: HTMLCanvasElement } | null = null;
function statics() {
  if (STATICS) return STATICS;
  const make = (w: number) => { const cv = document.createElement("canvas"); cv.width = cv.height = w; return [cv, cv.getContext("2d")!] as const; };
  const c = SIZE / 2, R = c - 40;
  const [base, b] = make(SIZE);
  const rim = b.createLinearGradient(0, 0, SIZE, SIZE);
  rim.addColorStop(0, "#fbe7a1"); rim.addColorStop(.35, "#d4a017"); rim.addColorStop(.65, "#8a6100"); rim.addColorStop(1, "#f6d365");
  b.beginPath(); b.arc(c, c, c - 4, 0, TAU); b.fillStyle = rim; b.fill();
  b.beginPath(); b.arc(c, c, R + 4, 0, TAU); b.fillStyle = "#5c0a14"; b.fill();
  // Centro: esfera roja con borde dorado
  const [hub, h] = make(SIZE);
  const g = h.createRadialGradient(c - 20, c - 20, 10, c, c, 80);
  g.addColorStop(0, "#ff5a6e"); g.addColorStop(.6, "#c8102e"); g.addColorStop(1, "#7a0b1c");
  h.beginPath(); h.arc(c, c, 78, 0, TAU); h.fillStyle = g; h.fill();
  h.lineWidth = 8; h.strokeStyle = "#f6d365"; h.stroke();
  // Estrella dorada con su brillo
  const [star, s] = make(STAR);
  s.translate(STAR / 2, STAR / 2);
  s.beginPath();
  for (let k = 0; k < 10; k++) {
    const rad = k % 2 ? 20 : 48, a = -Math.PI / 2 + k * Math.PI / 5;
    s.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  s.closePath();
  s.fillStyle = "#ffd166"; s.shadowColor = "#ffe9a8"; s.shadowBlur = 18; s.fill();
  return (STATICS = { base, hub, star });
}

function spinProgress(u: number) {
  const x = Math.min(1, Math.max(0, u)) * (PROFILE.length - 1), i = Math.floor(x), f = x - i;
  return i >= PROFILE.length - 1 ? 1 : PROFILE[i] + (PROFILE[i + 1] - PROFILE[i]) * f;
}

function decelProgress(u: number) {
  const clamped = Math.min(1, Math.max(0, u));
  return 1 - Math.pow(1 - clamped, 3.4);
}

// Sonido generado con Web Audio (sin archivos): "tic" al pasar cada porción. Los fuegos artificiales van sin sonido.
function useSounds() {
  const ctxRef = useRef<AudioContext | null>(null);
  const outRef = useRef<AudioNode | null>(null);
  const audio = () => {
    try {
      if (!ctxRef.current) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        const ac = new Ctx();
        // Un compresor evita que los "tic" seguidos saturen los parlantes.
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 6;
        comp.connect(ac.destination);
        ctxRef.current = ac; outRef.current = comp;
      }
      if (ctxRef.current.state === "suspended") ctxRef.current.resume().catch(() => {}); // sin un clic previo el navegador no deja sonar
      return ctxRef.current;
    } catch {
      return null;
    }
  };
  const tone = (freq: number, at: number, dur: number, type: OscillatorType, vol: number) => {
    try {
      const ac = audio();
      if (!ac || !outRef.current) return;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, ac.currentTime + at);
      g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + at + dur);
      o.connect(g).connect(outRef.current);
      o.start(ac.currentTime + at); o.stop(ac.currentTime + at + dur + .02);
    } catch { /* audio bloqueado: nunca detiene el giro */ }
  };
  return {
    unlock: () => { audio(); },
    // Tic del puntero contra un clavo: más bajito y agudo cuando la ruleta va rápido, claro y grave al frenar.
    tick: (speed = 1, suspense = false) => {
      const s = Math.min(3, Math.max(0, speed));
      if (suspense) {
        tone(740 + s * 90, 0, .055, "triangle", .095);
        tone(1420, 0, .022, "square", .035);
      } else {
        tone(1150 + s * 120, 0, .035, "square", .055 * Math.min(1, Math.max(.3, 1.25 - s * .32)));
      }
    },
    win: () => {
      tone(523.25, 0.00, 0.24, "triangle", 0.08);
      tone(659.25, 0.08, 0.26, "triangle", 0.085);
      tone(783.99, 0.16, 0.30, "triangle", 0.09);
      tone(1046.5, 0.24, 0.48, "sine", 0.10);
    },
  };
}

// Espejo (usuario TV): no tiene botones; repite en vivo los giros que se hacen desde otra pantalla.
const MIRROR_POLL_MS = 450;

export default function Wheel({ participants: initial, pastWinners = [], digits, canManage = false, mirror = false, modo = "normal", drawIds, otherWinners = [], initialSpeed = DEFAULT_WHEEL_SPEED }: { participants: WheelParticipant[]; pastWinners?: WheelParticipant[]; digits: number; canManage?: boolean; mirror?: boolean; modo?: "normal" | "cadetes" | "nombres"; drawIds?: string[]; otherWinners?: WheelParticipant[]; initialSpeed?: WheelSpeedLevel }) {
  const isNames = modo === "nombres";
  // Quien gana sale de la ruleta para que no pueda volver a salir.
  const [participants, setParticipants] = useState(initial);
  useEffect(() => setParticipants(initial), [initial]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const railWindowRef = useRef<HTMLDivElement>(null);
  const railListRef = useRef<HTMLUListElement>(null);
  const [rolls, setRolls] = useState(false);
  const rotation = useRef(0);
  const highlight = useRef(-1); // porción ganadora que brilla al detenerse
  const images = useRef(new Map<string, HTMLImageElement>());
  const busy = useRef(false); // candado inmediato: dos toques seguidos nunca lanzan dos giros
  const spinPhotos = useRef(new Map<string, HTMLCanvasElement>());
  const [photoProgress, setPhotoProgress] = useState<{ ready: number; total: number } | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [preload, setPreload] = useState<PreloadStatus | null>(null);
  const [preloadShown, setPreloadShown] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [suspense, setSuspense] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [current, setCurrent] = useState<WheelParticipant | null>(null);
  const [winner, setWinner] = useState<WheelParticipant | null>(null);
  const [showWin, setShowWin] = useState(false);
  // La lista de ganadores muestra los de las dos ruletas (normal y cadetes). Los de la otra ruleta (otherWinners)
  // solo se muestran: no cuentan como sorteos de esta (knownDraws) y "Reiniciar" no los toca.
  const [history, setHistory] = useState<WheelParticipant[]>(() => [...pastWinners, ...otherWinners]);
  const otherIds = useRef(new Set(otherWinners.map((w) => w.id)));
  const [error, setError] = useState<string | null>(null);
  const sounds = useSounds();
  const [queued, setQueued] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [mirrorQueue, setMirrorQueue] = useState<string[]>([]);
  // Todos los sorteos guardados (drawIds), no solo los ganadores que se ven: un ganador de cadetes que ya no se
  // dibuja (quitado de la lista, registro borrado) hacía que la TV lo tomara como sorteo nuevo y se recargara sin parar.
  const knownDraws = useRef(new Set([...pastWinners.map((w) => w.id), ...(drawIds ?? [])]));
  const closedRef = useRef<string | null>(null); // último cartel que cerró el admin (espejo)
  const [closedTick, setClosedTick] = useState(0);
  const winTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); // espera antes del cartel de ganador
  const [speed, setSpeed] = useState<WheelSpeedLevel>(() => normalizeWheelSpeed(initialSpeed));
  const speedRef = useRef<WheelSpeedLevel>(normalizeWheelSpeed(initialSpeed));
  const speedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mountedRef = useRef(true);
  const rafRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafRef.current);
      clearTimeout(winTimer.current);
      clearTimeout(speedTimerRef.current);
      pausePhotoPreload(false);
    };
  }, []);

  const onSpeedChange = useCallback((nextRaw: WheelSpeedLevel) => {
    const next = normalizeWheelSpeed(nextRaw);
    setSpeed(next);
    speedRef.current = next;
    if (mirror) return;
    clearTimeout(speedTimerRef.current);
    speedTimerRef.current = setTimeout(() => {
      void fetch("/api/draw/velocidad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ speed: next }),
      }).catch(() => {});
    }, 200);
  }, [mirror]);

  // Solo admin: quitar un ganador (vuelve a la ruleta) o todos, para repetir pruebas.
  const removeWinner = useCallback(async (w: WheelParticipant | null) => {
    if (spinning || removing) return;
    if (!confirm(w ? `¿Quitar a ${w.name} de los ganadores? Vuelve a la ruleta.` : "¿Quitar a TODOS los ganadores? Vuelven a la ruleta.")) return;
    setRemoving(w?.id ?? "all"); setError(null);
    try {
      const res = await fetch("/api/admin/draws", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(w ? { participantId: w.id, modo } : { all: true, modo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "No se pudo quitar el ganador");
      const targets = w ? [w] : history.filter((p) => !otherIds.current.has(p.id));
      const ids = new Set(targets.map((p) => p.id));
      const back = targets.filter((p) => !otherIds.current.has(p.id));
      ids.forEach((id) => {
        otherIds.current.delete(id);
        knownDraws.current.delete(id);
      });
      setHistory((h) => h.filter((p) => !ids.has(p.id)));
      if (back.length) {
        const backIds = new Set(back.map((p) => p.id));
        setParticipants((list) => [...list.filter((p) => !backIds.has(p.id)), ...back].sort((a, b) => a.number - b.number));
      }
      setWinner((cur) => (cur && ids.has(cur.id) ? null : cur));
      clearTimeout(winTimer.current);
      setShowWin(false);
      highlight.current = -1;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRemoving(null);
    }
  }, [spinning, removing, history, modo]);

  const n = participants.length;
  const seg = n ? TAU / n : TAU;
  const showPhotos = !isNames && n <= 40;
  const showNames = isNames ? n <= 120 : n <= 80;
  const showNumbers = n <= 400; // con más se ocultan los textos, pero se conserva una porción por participante
  // Con muchas personas el puntero pasa por cientos por segundo: mientras gira, el recuadro no descarga fotos
  // (se trabaría la TV y la red); solo pasan números e iniciales y la foto del ganador aparece al detenerse.


  const pad = (num: number) => String(num).padStart(digits, "0");
  // En la TV se muestra la cédula; el número de rifa queda solo si el inscrito no tiene cédula guardada.
  const label = (p: WheelParticipant) => p.cedula || pad(p.number);

  const indexAtPointer = useCallback((r: number) => {
    if (!n) return 0;
    const a = (((-Math.PI / 2 - r) % TAU) + TAU) % TAU;
    return Math.floor(a / seg) % n;
  }, [seg, n]);

  // Las porciones con sus nombres y fotos se dibujan una sola vez (sin girar) en un lienzo aparte;
  // mientras gira, cada cuadro solo copia ese disco rotado, así el giro va fluido aunque haya miles de personas.
  const disc = useRef<{ key: unknown; canvas: HTMLCanvasElement } | null>(null);
  const renderDisc = useCallback(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext("2d")!;
    const c = SIZE / 2, RIM = 34, R = c - RIM - 6, r = 0;

    // Una porción por persona, con los mismos límites que usa el puntero y la tarjeta.
    // El disco completo se guarda en caché: durante el giro solo se rota esta imagen.
    participants.forEach((p, i) => {
      // Si la cantidad deja la última porción con el mismo color que la primera, se usa otro.
      const ci = i === n - 1 && n > 1 && i % COLORS.length === 0 ? 2 : i % COLORS.length;
      const color = COLORS[ci];
      const a0 = r + i * seg, a1 = a0 + seg, mid = a0 + seg / 2;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R, a0, a1); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = "rgba(212,160,23,.85)";
      ctx.lineWidth = n <= 150 ? 2.5 : 0.6;
      if (n > 1 && showNumbers) ctx.stroke(); // en porciones muy finas, los bordes taparían los colores
      if (!showNumbers) return;

      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(mid);
      const img = p.photoUrl ? images.current.get(p.photoUrl) : undefined;
      let textEnd = R - 20;
      if (showPhotos) {
        const pr = Math.min(46, Math.max(14, Math.sin(Math.min(seg / 2, Math.PI / 2.4)) * (R - 70) * 0.85));
        const px = R - pr - 14;
        ctx.save();
        ctx.beginPath(); ctx.arc(px, 0, pr, 0, TAU); ctx.fillStyle = "#fff"; ctx.fill(); ctx.clip();
        ctx.translate(px, 0);
        ctx.rotate(Math.PI / 2);
        if (img?.complete && img.naturalWidth) {
          const s = Math.max((pr * 2) / img.naturalWidth, (pr * 2) / img.naturalHeight);
          const dy = img.naturalHeight > img.naturalWidth
            ? -pr - (img.naturalHeight * s - pr * 2) * 0.18
            : -img.naturalHeight * s / 2;
          ctx.drawImage(img, -img.naturalWidth * s / 2, dy, img.naturalWidth * s, img.naturalHeight * s);
        } else {
          ctx.fillStyle = "#7a0b1c";
          ctx.font = `800 ${Math.round(pr * .8)}px system-ui, sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(initials(p.name), 0, 1);
        }
        ctx.restore();
        ctx.beginPath(); ctx.arc(px, 0, pr, 0, TAU);
        ctx.strokeStyle = "#f6d365"; ctx.lineWidth = 4; ctx.stroke();
        textEnd = px - pr - 10;
      }
      ctx.fillStyle = LIGHT.has(color) ? "#7a0b1c" : "#fff";
      ctx.textAlign = "right"; ctx.textBaseline = "middle";
      const fs = Math.max(isNames ? 10.5 : 11, Math.min(isNames ? 28 : 30, Math.sin(Math.min(seg / 2, Math.PI / 2.4)) * textEnd * 0.9));
      ctx.font = `800 ${fs}px system-ui, sans-serif`;
      // Se prueba de más largo a más corto y solo se corta con "…" si ni el primer nombre cabe.
      const room = textEnd - (isNames ? 92 : 96), words = p.name.split(" ").filter(Boolean);
      const id = label(p);
      const shortTwo = words.slice(0, 2).join(" ");
      const firstWord = words[0] ?? p.name;
      const options = isNames
        ? [...new Set([p.name, shortTwo, firstWord].filter(Boolean))]
        : showNames ? [shortTwo, firstWord].map((w) => `${id} · ${w}`) : [id];
      const minLen = isNames ? 4 : id.length + 4;
      let t = options.find((o) => ctx.measureText(o).width <= room);
      if (!t) {
        t = options.at(-1)!;
        while (ctx.measureText(t + "…").width > room && t.length > minLen) t = t.slice(0, -1);
        t = t.length > minLen ? t + "…" : isNames ? firstWord : id;
      }
      if (isNames && !LIGHT.has(color)) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,.3)";
        ctx.shadowBlur = 4;
        ctx.fillText(t, textEnd, 0);
        ctx.restore();
      } else {
        ctx.fillText(t, textEnd, 0);
      }
      ctx.restore();
    });
    return canvas;
  }, [participants, n, seg, showPhotos, showNames, showNumbers, digits, isNames]); // eslint-disable-line react-hooks/exhaustive-deps

  const draw = useCallback(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx || !n) return;
    const c = SIZE / 2, R = c - 40, r = rotation.current, s = statics();
    if (disc.current?.key !== renderDisc) disc.current = { key: renderDisc, canvas: renderDisc() };
    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(s.base, 0, 0);
    ctx.save(); ctx.translate(c, c); ctx.rotate(r); ctx.drawImage(disc.current.canvas, -c, -c); ctx.restore();

    // Porción ganadora: se ilumina en dorado (al menos unos grados de ancho para que se vea con miles)
    if (highlight.current >= 0) {
      const w = Math.max(seg, .07), mid = r + (highlight.current + .5) * seg;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, R, mid - w / 2, mid + w / 2); ctx.closePath();
      ctx.fillStyle = "rgba(255,240,180,.35)"; ctx.fill();
      ctx.shadowColor = "#ffd166"; ctx.shadowBlur = 30; ctx.lineWidth = 8; ctx.strokeStyle = "#ffe08a"; ctx.stroke();
      ctx.restore();
    }

    // Centro: esfera roja con estrella dorada
    ctx.drawImage(s.hub, 0, 0);
    ctx.save(); ctx.translate(c, c); ctx.rotate(r * .25); ctx.drawImage(s.star, -STAR / 2, -STAR / 2); ctx.restore();
  }, [renderDisc, n, seg]);

  // Precarga: al abrir la ruleta se bajan de a pocas las fotos de todos, así al girar no hay que esperarlas.
  const photoKey = useMemo(() => participants.flatMap((p) => p.photoUrl ? [p.photoUrl] : []).join("\n"), [participants]);
  useEffect(() => {
    if (!photoKey) { setPreload(null); return; }
    return preloadPhotos(photoKey.split("\n"), setPreload);
  }, [photoKey]);
  const preloadDone = !!preload && preload.ready >= preload.total;
  useEffect(() => {
    if (!preloadDone) { setPreloadShown(true); return; }
    const t = setTimeout(() => setPreloadShown(false), 8000); // el aviso "listas" se va solo
    return () => clearTimeout(t);
  }, [preloadDone]);

  useEffect(() => {
    if (!showPhotos) return;
    participants.forEach((p) => {
      if (!p.photoUrl || images.current.has(p.photoUrl)) return;
      const img = new Image();
      img.onload = () => { disc.current = null; draw(); }; // la foto llegó: se vuelve a dibujar el disco con ella
      img.src = p.photoUrl;
      images.current.set(p.photoUrl, img);
    });
  }, [participants, showPhotos, draw]);

  // En reposo el puntero queda en el centro de una porción (nunca sobre una línea),
  // así el número del recuadro coincide sin dudas con el de la ruleta.
  useEffect(() => {
    if (n) {
      const i = indexAtPointer(rotation.current);
      rotation.current = -Math.PI / 2 - (i + 0.5) * seg;
      setCurrent(participants[i]);
    }
    draw();
  }, [draw, n, seg, participants, indexAtPointer]);

  // Al cerrar la pantalla de ganador, esa persona desaparece de la ruleta.
  const closeWin = useCallback(() => {
    clearTimeout(winTimer.current); // si el cartel aún no salía, ya no sale
    // Admin: avisa que cerró este cartel para que la TV espejo lo cierre también (si falla, la TV lo cierra al siguiente giro).
    if (!mirror && winner) fetch("/api/draw/cerrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ participantId: winner.id }) }).catch(() => {});
    setShowWin(false);
    highlight.current = -1;
    setParticipants((list) => (winner ? list.filter((p) => p.id !== winner.id) : list));
    // El recuadro vuelve a mostrar a quien señala el puntero; el ganador queda en la lista de abajo.
    setWinner(null);
  }, [winner, mirror]);
  useEffect(() => {
    if (!showWin) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeWin(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showWin, closeWin]);

  // Espacio o Enter: gira (o, con el cartel de ganador abierto, lo cierra y gira otra vez).
  // Si hay un botón enfocado, el navegador ya lo activa con esas teclas.
  const keySpin = useRef<() => void>(() => {});
  keySpin.current = () => {
    if (spinning || mirror) return;
    if (winner) { closeWin(); setQueued(true); } else spin();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " && e.key !== "Enter") return;
      // Un botón enfocado pero oculto (p. ej. en modo presentador, que esconde los botones) no se activa: ahí gira la tecla.
      const el = e.target;
      const visibleControl = (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement) && el.getClientRects().length > 0;
      if (e.repeat || visibleControl || el instanceof HTMLInputElement) return;
      e.preventDefault();
      keySpin.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // La ruleta toma el tamaño más grande que cabe en la pantalla sin scroll:
  // en PC entre los ganadores y el recuadro; en celular, el alto que dejan libre la fila de ganadores y el recuadro.
  useEffect(() => {
    const stage = stageRef.current, card = cardRef.current, box = boxRef.current, rail = railRef.current;
    if (!stage || !card || !box || !rail) return;
    const page = stage.closest(".xmas-page") as HTMLElement | null;
    const fit = () => {
      const vh = Math.floor(window.visualViewport?.height || window.innerHeight);
      if (page && vh > 0) page.style.setProperty("--app-h", `${vh}px`);
      const stacked = window.matchMedia(STACKED_MQ).matches;
      const POINTER = 0.06; // la estrella del puntero sobresale ~6 % por arriba
      // En celular vertical los ganadores son una fila entre la ruleta y el recuadro (le quitan alto, no ancho);
      // en PC/TV son una columna a la izquierda.
      const railW = !stacked && rail.offsetWidth ? rail.offsetWidth + 24 : 0;
      const railH = stacked && rail.offsetHeight ? rail.offsetHeight : 0;
      const gaps = railH > 0 ? 16 : 8;
      const availH = stacked ? stage.clientHeight - card.offsetHeight - railH - gaps - 12 : stage.clientHeight;
      const availW = stage.clientWidth - railW - (stacked ? 4 : card.offsetWidth + 24);
      const size = Math.max(140, Math.floor(Math.min(availW, availH / (1 + POINTER))));
      box.style.width = `${size}px`;
      stage.style.setProperty("--wheel", `${size}px`);
    };
    fit();
    const raf = requestAnimationFrame(fit);
    const settle = setTimeout(fit, 180);
    const ro = new ResizeObserver(fit);
    ro.observe(stage); ro.observe(card); ro.observe(rail);
    window.addEventListener("resize", fit);
    window.addEventListener("orientationchange", fit);
    window.visualViewport?.addEventListener("resize", fit);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settle);
      ro.disconnect();
      window.removeEventListener("resize", fit);
      window.removeEventListener("orientationchange", fit);
      window.visualViewport?.removeEventListener("resize", fit);
    };
  }, [n]);

  // El carrusel de ganadores solo se activa cuando la lista no cabe en su columna.
  useEffect(() => {
    const win = railWindowRef.current;
    if (!win) return;
    const check = () => {
      const list = railListRef.current;
      if (!list) return;
      // En celular vertical los ganadores son una fila horizontal deslizable: no rueda (si no, se verían repetidos).
      if (window.matchMedia(STACKED_MQ).matches) return setRolls(false);
      const single = list.scrollHeight / (rolls ? 2 : 1);
      setRolls(single > win.clientHeight + 2);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(win);
    return () => ro.disconnect();
  }, [history.length, rolls]);

  // "Girar otra vez": espera a que el ganador salga de la ruleta y luego gira con la lista nueva.
  useEffect(() => {
    if (!queued || showWin) return;
    setQueued(false);
    if (participants.length) spin();
  }, [queued, showWin, participants]); // eslint-disable-line react-hooks/exhaustive-deps

  // Espejo: consulta rápido qué sorteos hay. Un sorteo nuevo se gira aquí hasta la misma persona;
  // si quitaron ganadores o cambió el modo, se recarga en cuanto termine cualquier giro en curso.
  useEffect(() => {
    if (!mirror) return;
    let stop = false, timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch("/api/draw", { cache: "no-store", signal: AbortSignal.timeout(4500) });
        if (res.ok) {
          const { draws, closed, modo: modoAhora, speed: serverSpeed } = (await res.json()) as { draws: { participantId: string }[]; closed?: string | null; modo?: string; speed?: number };
          if (serverSpeed !== undefined) {
            const normalized = normalizeWheelSpeed(serverSpeed);
            if (normalized !== speedRef.current) {
              speedRef.current = normalized;
              setSpeed(normalized);
            }
          }
          const modeChanged = !!modoAhora && modoAhora !== modo;
          if (modeChanged && !busy.current) { location.reload(); return; }
          closedRef.current = closed ?? null;
          const ids = draws.map((d) => d.participantId), now = new Set(ids);
          const drawsRemoved = [...knownDraws.current].some((id) => !now.has(id));
          if (drawsRemoved && !busy.current) { location.reload(); return; }
          if (!modeChanged && !drawsRemoved) {
            const fresh = ids.filter((id) => !knownDraws.current.has(id));
            if (fresh.length) { fresh.forEach((id) => knownDraws.current.add(id)); setMirrorQueue((q) => [...q, ...fresh]); }
            else setClosedTick((t) => t + 1); // revisa si el admin cerró el cartel del ganador actual
          }
        }
      } catch { /* sin red o timeout: se reintenta en el siguiente ciclo sin congelar la TV */ }
      if (!stop) timer = setTimeout(tick, MIRROR_POLL_MS);
    };
    timer = setTimeout(tick, MIRROR_POLL_MS);
    return () => { stop = true; clearTimeout(timer); };
  }, [mirror, modo]);
  // La TV: el navegador solo deja sonar después de un clic o tecla; además se recarga cada 6 h en reposo
  // porque los enlaces de las fotos vencen a las 12 h.
  useEffect(() => {
    if (!mirror) return;
    const unlock = () => sounds.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const loadedAt = Date.now();
    const iv = setInterval(() => { if (Date.now() - loadedAt > 6 * 3600e3 && !busy.current && !document.querySelector(".win-overlay")) location.reload(); }, 60e3);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); clearInterval(iv); };
  }, [mirror]); // eslint-disable-line react-hooks/exhaustive-deps

  // Espejo: si el admin ya cerró el cartel de este ganador, la TV lo cierra igual (solo cuando ya terminó de girar).
  useEffect(() => {
    if (mirror && winner && showWin && !spinning && !busy.current && closedRef.current === winner.id) closeWin();
  }, [mirror, winner, showWin, spinning, closedTick, closeWin]);

  // Gira los sorteos pendientes uno por uno; antes cierra el cartel del ganador anterior (y lo saca de la ruleta).
  useEffect(() => {
    if (!mirror || !mirrorQueue.length || spinning || busy.current) return;
    if (winner) { closeWin(); return; }
    const [next, ...rest] = mirrorQueue;
    setMirrorQueue(rest);
    if (!participants.some((p) => p.id === next)) { location.reload(); return; }
    spin(next);
  }, [mirror, mirrorQueue, spinning, winner, participants]); // eslint-disable-line react-hooks/exhaustive-deps

  async function spin(mirrored?: string) {
    // Si el ganador anterior sigue en pantalla (el cartel aún no sale) no se gira: así nunca queda pegado.
    if (busy.current || spinning || winner || !n || (mirror && !mirrored)) return;
    busy.current = true;
    clearTimeout(winTimer.current);
    sounds.unlock();
    setError(null);
    setPhotoNotice(null);
    setPhotoProgress(null);
    if (!isNames) pausePhotoPreload(true); // la red queda libre para el sorteo y las fotos de este giro
    setCurrent(participants[indexAtPointer(rotation.current)] ?? null);
    setWinner(null);
    setShowWin(false);
    setSpinning(true);
    setSuspense(false);
    setFetching(!mirrored);
    highlight.current = -1;

    const cfg = wheelSpeedConfig(speedRef.current);
    const PEGS = Math.min(n, 32), pegArc = TAU / PEGS;
    let lastTick = 0, lastBlink = 0, lastPeg = -1;
    let preSpinRunning = false;
    let preTurns = 0;
    let preT0 = 0;
    const stopPreSpin = () => {
      preSpinRunning = false;
      cancelAnimationFrame(rafRef.current);
    };

    try {
      let winnerId = mirrored;
      if (!winnerId) {
        // Arranque instantáneo (0 ms): la ruleta empieza a girar de inmediato mientras el servidor confirma el ganador.
        const preStart = rotation.current;
        preT0 = performance.now();
        let preLast = preT0, preCardAt = 0;
        preSpinRunning = true;
        const preFrame = (now: number) => {
          if (!preSpinRunning || !mountedRef.current) return;
          const dtMs = now - preT0;
          const stepSec = Math.min(0.05, Math.max(0, (now - preLast) / 1000));
          preLast = now;
          let speed = 1.6;
          if (dtMs < 140) {
            rotation.current = preStart - 0.14 * Math.sin((Math.PI * dtMs) / 140);
          } else {
            const ramp = Math.min(1, (dtMs - 140) / 280);
            const omega = cfg.preOmega * (ramp * ramp * (3 - 2 * ramp));
            rotation.current += omega * stepSec;
            speed = Math.max(0.8, omega / 3.5);
          }
          preTurns = Math.max(0, (rotation.current - preStart) / TAU);
          if (now - lastBlink > 160 && boxRef.current) {
            lastBlink = now;
            boxRef.current.style.setProperty("--blink", `${Math.min(1, Math.max(.12, .25 / Math.max(speed, .01)))}s`);
            boxRef.current.style.setProperty("--glow", `${Math.min(1, speed / 2.2).toFixed(2)}`);
          }
          draw();
          if (now - preCardAt >= CARD_INTERVAL_MS) {
            preCardAt = now;
            cardRef.current?.style.setProperty("--flip", "80ms");
            setCurrent(participants[indexAtPointer(rotation.current)]);
          }
          const peg = Math.floor((((-Math.PI / 2 - rotation.current) % TAU) + TAU) % TAU / pegArc);
          if (peg !== lastPeg) {
            lastPeg = peg;
            if (now - lastTick > 60) {
              lastTick = now;
              sounds.tick(speed);
              pointerRef.current?.animate(KICK, { duration: 110, easing: "ease-out" });
            }
          }
          rafRef.current = requestAnimationFrame(preFrame);
        };
        rafRef.current = requestAnimationFrame(preFrame);

        // Si la red se cuelga, a los 20 s se avisa y el botón vuelve a quedar listo (nunca "Girando…" para siempre).
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20000);
        let res: Response | null = null, json: { error?: string; participantId?: string } = {};
        try {
          res = await fetch("/api/draw", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: participants.map((p) => p.id), modo }), signal: ctrl.signal,
          });
          json = await res.json().catch(() => ({ error: "Respuesta inválida del servidor" }));
        } catch { /* sin respuesta: se revisa abajo si el sorteo igual quedó guardado */ } finally {
          clearTimeout(timer);
        }
        if (res?.ok && json.participantId) winnerId = json.participantId;
        else if (res?.status === 409) throw new Error(json.error ?? "No se pudo sortear"); // respuesta clara: no hubo sorteo
        else {
          // La respuesta se perdió o hubo un error: puede que el ganador SÍ haya quedado guardado.
          winnerId = (await lastSavedDraw()) ?? undefined;
          if (!winnerId) throw new Error(res ? `${json.error ?? "No se pudo sortear"}. Vuelve a girar.` : "Sin conexión con el servidor. Revisa el internet y vuelve a girar.");
        }
      }
      if (!mountedRef.current) return;
      stopPreSpin();
      setFetching(false);
      const idx = participants.findIndex((p) => p.id === winnerId);
      if (idx < 0) throw new Error("El ganador no está en la ruleta. Recarga la página.");
      const start = rotation.current;
      const isLiveSpin = !mirrored;
      const preElapsedMs = preT0 ? performance.now() - preT0 : 0;
      const durMs = isLiveSpin ? Math.max(cfg.minDecelMs, cfg.decelMs - Math.min(cfg.decelMs - cfg.minDecelMs, preElapsedMs)) : cfg.mirrorMs;
      const minTurns = isLiveSpin ? Math.max(2, cfg.turns - Math.floor(preTurns)) : cfg.mirrorTurns;
      // Ángulo final: centro del segmento ganador bajo el puntero (arriba), con leve sesgo cerca del borde para mayor suspenso
      const jitter = (Math.random() * 0.52 - 0.14) * seg;
      let target = -Math.PI / 2 - (idx + 0.5) * seg + jitter;
      const minEnd = start + TAU * minTurns;
      target += Math.ceil((minEnd - target) / TAU) * TAU;

      // Secuencia fija de 100 ms; sin espera bloqueante de fotos (waitMs = 0) para mantener fluidez total.
      const cardPlan = Array.from({ length: Math.ceil(durMs / CARD_INTERVAL_MS) + 1 }, (_, step) => {
        const t = Math.min(1, step * CARD_INTERVAL_MS / durMs);
        const prog = isLiveSpin ? decelProgress(t) : spinProgress(t);
        const wind = !isLiveSpin && t < WIND_UP ? -.16 * Math.sin(Math.PI * t / WIND_UP) : 0;
        return participants[indexAtPointer(start + (target - start) * prog + wind)];
      });
      cardPlan[cardPlan.length - 1] = participants[idx];
      if (!isNames) {
        const result = prepareSpinPhotos(
          [participants[idx], ...cardPlan].flatMap((p) => p.photoUrl ? [p.photoUrl] : []),
          () => {},
          0,
        );
        spinPhotos.current = result.photos;
        void result.done.then(() => {
          if (!mountedRef.current) return;
          const missing = new Set(cardPlan.filter((p) => !p.photoUrl || !result.photos.has(p.photoUrl)).map((p) => p.id)).size;
          if (missing) setPhotoNotice(`${missing} participante${missing === 1 ? "" : "s"} de la secuencia sin foto disponible; se mostraron sus iniciales.`);
        });
      }
      setCurrent(cardPlan[0]);

      const t0 = performance.now();
      let lastCard = -1;
      let inSuspense = false;
      await new Promise<void>((done) => {
        const frame = (now: number) => {
          if (!mountedRef.current) { done(); return; }
          const t = Math.min(1, (now - t0) / durMs);
          if (t >= 0.68 && !inSuspense) {
            inSuspense = true;
            setSuspense(true);
          }
          const prog = isLiveSpin ? decelProgress(t) : spinProgress(t);
          const wind = !isLiveSpin && t < WIND_UP ? -.16 * Math.sin(Math.PI * t / WIND_UP) : 0;
          rotation.current = start + (target - start) * prog + wind;
          const progNext = isLiveSpin ? decelProgress(t + .01) : spinProgress(t + .01);
          const speed = (progNext - prog) / .01;
          if (now - lastBlink > 160 && boxRef.current) {
            lastBlink = now;
            if (inSuspense) {
              boxRef.current.style.setProperty("--blink", "0.28s");
              boxRef.current.style.setProperty("--glow", (0.55 + 0.35 * Math.sin(now / 140)).toFixed(2));
            } else {
              boxRef.current.style.setProperty("--blink", `${Math.min(1, Math.max(.12, .25 / Math.max(speed, .01)))}s`);
              boxRef.current.style.setProperty("--glow", `${Math.min(1, speed / 2.5).toFixed(2)}`);
            }
          }
          draw();
          const card = Math.min(cardPlan.length - 1, Math.floor((now - t0) / CARD_INTERVAL_MS));
          if (card !== lastCard) {
            lastCard = card;
            cardRef.current?.style.setProperty("--flip", "80ms");
            setCurrent(cardPlan[card]);
          }
          const peg = Math.floor((((-Math.PI / 2 - rotation.current) % TAU) + TAU) % TAU / pegArc);
          if (peg !== lastPeg) {
            lastPeg = peg;
            if (now - lastTick > (inSuspense ? 40 : 60)) {
              lastTick = now;
              sounds.tick(speed, inSuspense);
              pointerRef.current?.animate(inSuspense ? KICK_TENSE : KICK, { duration: inSuspense ? 180 : 110, easing: "ease-out" });
            }
          }
          if (t < 1) rafRef.current = requestAnimationFrame(frame); else done();
        };
        rafRef.current = requestAnimationFrame(frame);
      });
      if (!mountedRef.current) return;
      boxRef.current?.style.setProperty("--glow", "0");
      highlight.current = idx;
      draw();
      sounds.win();
      setSuspense(false);
      const w = participants[idx];
      setWinner(w);
      setHistory((h) => [w, ...h]);
      winTimer.current = setTimeout(() => { if (mountedRef.current) setShowWin(true); }, mirrored ? Math.max(180, cfg.revealMs - 50) : cfg.revealMs);
    } catch (e) {
      stopPreSpin();
      if (mountedRef.current) {
        if (n) {
          const i = indexAtPointer(rotation.current);
          rotation.current = -Math.PI / 2 - (i + 0.5) * seg;
          setCurrent(participants[i]);
          draw();
        }
        boxRef.current?.style.setProperty("--glow", "0");
        setError(e instanceof Error ? e.message : "Error");
      }
    } finally {
      stopPreSpin();
      busy.current = false;
      pausePhotoPreload(false);
      if (mountedRef.current) {
        setPhotoProgress(null);
        setFetching(false);
        setSuspense(false);
        setSpinning(false);
      }
    }
  }

  async function lastSavedDraw(): Promise<string | null> {
    try {
      const r = await fetch("/api/draw", { cache: "no-store", signal: AbortSignal.timeout(6000) });
      const { draws, modo: modoAhora } = (await r.json()) as { draws?: { participantId: string }[]; modo?: string };
      if (modoAhora && modoAhora !== modo) return null;
      const last = draws?.at(-1)?.participantId;
      const won = new Set(history.map((h) => h.id));
      return last && participants.some((p) => p.id === last) && !won.has(last) ? last : null;
    } catch {
      return null;
    }
  }

  // Si una foto no carga (enlace vencido o red lenta) se muestran las iniciales, nunca el texto alternativo gigante.
  const [badPhotos, setBadPhotos] = useState<Set<string>>(() => new Set());
  const markBad = (u: string) => setBadPhotos((s) => (s.has(u) ? s : new Set(s).add(u)));
  // La tarjeta pinta retratos preparados; nombre y foto cambian juntos sin esperar a un <img> nuevo.
  const face = (p: WheelParticipant | null, size: number, font: string, stack = false) => {
    const fallback = <div className="xmas-initials" style={{ width: size, height: size, fontSize: font }}>{p ? initials(p.name) : "🎁"}</div>;
    const url = p?.photoUrl;
    const prepared = url ? spinPhotos.current.get(url) : undefined;
    if (prepared) return <canvas key={url} width={192} height={192} role="img" aria-label={p?.name ? `Foto de ${p.name}` : "Foto"}
      style={{ width: size, height: size, borderRadius: "50%" }}
      ref={(el) => { if (el) el.getContext("2d")?.drawImage(prepared, 0, 0); }} />;
    if (!url || badPhotos.has(url) || (spinning && stack)) return fallback;
    // Historial y fotos fuera de la secuencia conservan el renderizado habitual con fallback.
    const img = <img key={url} src={url} alt="" className={spinning ? "ok" : undefined} style={{ width: size, height: size }} onError={() => markBad(url)}
      onLoad={(e) => { e.currentTarget.classList.add("ok"); }}
      // Una foto que falló antes de que la página terminara de cargar no dispara onError: se revisa al montarla.
      ref={(el) => { if (!el?.complete) return; if (el.naturalWidth) el.classList.add("ok"); else markBad(url); }} />;
    // Recuadro y cartel de ganador: las iniciales quedan debajo y la foto aparece encima solo cuando ya cargó,
    // así el círculo nunca se ve vacío aunque la foto tarde o no llegue.
    return stack ? <span className="face-stack" key={url}>{fallback}{img}</span> : img;
  };

  // Mientras gira, el recuadro cambia en cada cuadro: las luces y la lista de ganadores se guardan ya armadas
  // para que React no las vuelva a recorrer 60 veces por segundo.
  const bulbs = useMemo(() => Array.from({ length: BULBS }, (_, i) => (
    <i key={i} style={{ transform: `translate(-50%, -50%) rotate(${(i * 360) / BULBS}deg) translateY(-48cqw)`, animationDelay: `${(i % 4) * .18}s` }} className={`b${i % 4}`} />
  )), []);
  const rail = useMemo(() => history.length ? (
    // Si los ganadores no caben, la lista se duplica y baja sin parar (al terminar una vuelta empieza de nuevo sin saltos).
    // Si caben, se muestran quietos y una sola vez, para que en la TV nadie crea que hay ganadores repetidos.
    <div className={`rail-window${rolls ? " is-rolling" : ""}`} ref={railWindowRef}>
      <ul key={`${history.length}-${rolls}`} ref={railListRef} className={rolls ? "rolling" : ""}
        style={rolls ? { animationDuration: `${Math.max(history.length, 6) * 2.4}s` } : undefined}>
        {(rolls ? [0, 1] : [0]).flatMap((copy) =>
          history.map((h, i) => (
            <li key={`${copy}-${h.id}`} aria-hidden={copy > 0 || undefined}>
              <div className="float" style={{ animationDelay: `${-(i % 5) * .6}s` }}>
                {isNames ? (
                  <>
                    <span className="w-pos">{history.length - i}.º</span>
                    <span className="w-name">{h.name}</span>
                  </>
                ) : (
                  <>
                    {face(h, 40, ".85rem")}
                    <span className="w-num"><span className="w-pos">{history.length - i}.º</span>{label(h)}</span>
                    <span className="w-name">{h.name}</span>
                  </>
                )}
                {canManage && (
                  <button type="button" className="w-del" title="Quitar ganador" aria-label={`Quitar a ${h.name} de los ganadores`}
                    tabIndex={copy > 0 ? -1 : undefined} disabled={spinning || !!removing} onClick={() => removeWinner(h)}>
                    {removing === h.id ? <span className="spinner" /> : "✕"}
                  </button>
                )}
              </div>
            </li>
          )))}
      </ul>
    </div>
  ) : <p className="w-empty">🎁 Aquí aparecerán los ganadores</p>, [history, rolls, digits, badPhotos, canManage, spinning, removing, removeWinner, isNames]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sin nadie en la ruleta: pantalla final con todos los ganadores (o aviso si aún no hay inscritos).
  if (!n) return history.length ? (
    <div className={`xmas-done${isNames ? " is-names" : ""}`}>
      <div className="xmas-done-title">🎉 ¡Sorteo terminado!</div>
      <p className="xmas-done-sub">Todos los participantes ya ganaron un premio. ¡Felicidades!</p>
      <ul className="xmas-done-list">
        {[...history].reverse().map((h, i) => (
          <li key={h.id} style={{ animationDelay: `${i * .08}s` }}>
            <span className="xmas-done-pos">{i + 1}</span>
            {!isNames && face(h, 56, "1rem")}
            {!isNames && <span className="w-num">{label(h)}</span>}
            <span className="w-name">{h.name}</span>
          </li>
        ))}
      </ul>
      {canManage && (
        <button type="button" className="btn secondary xmas-ghost" onClick={() => removeWinner(null)} disabled={!!removing}>
          Reiniciar ganadores
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  ) : <div className="xmas-card xmas-empty">🎟️ Aún no hay participantes inscritos.</div>;

  // Quieta y sin ganador (al empezar y entre giros) la tarjeta no muestra a nadie: así nadie cree que ya hay un ganador.
  const idle = !winner && !spinning;
  const shown = idle ? null : winner ?? current;

  return (
    <div className="stage" ref={stageRef}>
      {/* Ganadores a la izquierda: cada nuevo cae desde arriba y todos flotan suavemente */}
      <aside className={`winners-rail${history.length ? "" : " empty"}${isNames ? " is-names" : ""}`} ref={railRef} aria-label="Ganadores">
        <div className="xmas-label">🏆 Ganadores{history.length ? ` (${history.length})` : ""}
          {canManage && history.length > 0 && (
            <button type="button" className="w-reset" onClick={() => removeWinner(null)} disabled={spinning || !!removing}>
              {removing === "all" ? <span className="spinner" /> : "Reiniciar"}
            </button>
          )}
        </div>
        {rail}
      </aside>

      <div ref={boxRef} className={`wheel-box xmas-wheel${fetching ? " is-preparing" : ""}${spinning ? " is-spinning" : ""}${suspense ? " is-suspense" : ""}${winner && !spinning ? " has-winner" : ""}`}>
        <div className="xmas-pointer" ref={pointerRef}><span>⭐</span></div>
        <canvas ref={canvasRef} width={SIZE} height={SIZE} aria-label="Ruleta de participantes" />
        <div className="bulbs" aria-hidden="true">{bulbs}</div>
      </div>

      <aside className={`xmas-card winner${isNames ? " is-names" : ""}${spinning ? " is-spinning" : ""}${suspense ? " is-suspense" : ""}${winner && !spinning ? " is-win" : ""}`} ref={cardRef}>
        <div className={`xmas-label${idle ? " is-ref" : ""}`}>{winner ? "🎉 ¡Ganador!" : suspense ? "✨ ¡Casi listo…!" : fetching ? "⚡ Sorteando…" : photoProgress ? <><span className="photo-prep">Preparando fotos…</span><span className="photo-prep-alt">🎶 Girando…</span></> : spinning ? "🎶 Girando…" : "🎄 ¡Listos para el sorteo!"}</div>
        {isNames ? (
          <>
            <div className="names-emblem" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="64" height="64" fill="none">
                <defs>
                  <linearGradient id="nomStarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#fff8d6" />
                    <stop offset="55%" stopColor="#ffd166" />
                    <stop offset="100%" stopColor="#b87e00" />
                  </linearGradient>
                </defs>
                <circle cx="32" cy="32" r="28" stroke="url(#nomStarGrad)" strokeWidth="1.5" opacity=".45" />
                <path d="M32 11l5.6 12.1L51 24.8l-9.9 9.1 2.7 13.1L32 40.3 20.2 47l2.7-13.1L13 24.8l13.4-1.7L32 11z" fill="url(#nomStarGrad)" stroke="#7a0b1c" strokeWidth="1.2" strokeLinejoin="round" />
              </svg>
            </div>
            <div className={`names-spotlight${idle ? " is-idle" : ""}`} key={`ns-${shown?.id ?? "idle"}`}>
              {shown ? shown.name : "¡Gira la ruleta!"}
            </div>
          </>
        ) : (
          <>
            <div className="xmas-face">{face(shown, 150, "3.2rem", true)}</div>
            <div className="num"><span className="num-ced">{shown ? label(shown) : idle ? "\u00a0" : "—"}</span></div>
            {/* Nombre y grado ocupan siempre el mismo alto: la tarjeta no salta mientras gira. */}
            <div className="xmas-name">{shown?.name ?? (idle ? "¡Gira la ruleta!" : "\u00a0")}</div>
            {/* Ruleta de cadetes: todos son cadetes, así que no se muestra grado mientras gira; "Cadete" sale solo con el ganador. */}
            <div className="xmas-rank">{modo === "cadetes" ? (winner && !spinning ? winner.rank || "Cadete" : "\u00a0") : shown ? shown.rank || "Civil" : "\u00a0"}</div>
          </>
        )}
        <button className="btn xmas-btn" onClick={() => { if (winner && !spinning) { closeWin(); setQueued(true); } else { spin(); } }} disabled={spinning}>
          {spinning ? <><span className="spinner" /> Girando…</> : "🎁 Girar ruleta"}
        </button>
        {!mirror && (
          <div className="speed-control">
            <div className="speed-head">
              <label htmlFor="wheel-speed">Velocidad</label>
              <span className="speed-val">{wheelSpeedConfig(speed).label}</span>
            </div>
            <div className="speed-row">
              <button type="button" className="speed-step" onClick={() => onSpeedChange(normalizeWheelSpeed(speed - 1))} disabled={speed <= 1} aria-label="Más lento">🐢</button>
              <input
                id="wheel-speed"
                className="speed-range"
                type="range"
                min={1}
                max={5}
                step={1}
                value={speed}
                aria-label="Velocidad de la ruleta"
                onChange={(e) => onSpeedChange(normalizeWheelSpeed(Number(e.target.value)))}
              />
              <button type="button" className="speed-step" onClick={() => onSpeedChange(normalizeWheelSpeed(speed + 1))} disabled={speed >= 5} aria-label="Más rápido">⚡</button>
            </div>
          </div>
        )}
        {photoProgress && <p className="small photo-prep" role="status">{photoProgress.total ? `${photoProgress.ready} / ${photoProgress.total} fotos revisadas` : "Consultando el sorteo…"}</p>}
        {photoNotice && <p className="small photo-prep" role="status">{photoNotice}</p>}
        {!isNames && preload && preload.total > 0 && preloadShown && !spinning && (
          <p className="small preload-status" role="status">
            {preloadDone ? `✓ Fotos listas (${preload.total - preload.failed}${preload.failed ? `, ${preload.failed} sin foto` : ""})` : `Precargando fotos ${preload.ready} / ${preload.total}`}
          </p>
        )}
        <p className="key-hint"><kbd>Espacio</kbd> girar · <kbd>F</kbd> pantalla completa</p>
        {error && <p className="error">{error}</p>}
      </aside>

      {showWin && winner && (
        <div className={`win-overlay${isNames ? " is-names" : ""}`} role="dialog" aria-modal="true" aria-label={`Ganador ${winner.name}`} onClick={closeWin}>
          <WavingFlag />
          <Fireworks active />
          <div className="win-content" onClick={(e) => e.stopPropagation()}>
            <div className="win-pos">Ganador n.º {history.length}</div>
            <div className="win-title" data-text="¡GANADOR!">¡GANADOR!</div>
            {isNames ? (
              <>
                <div className="win-crest" aria-hidden="true">
                  <span className="win-crest-line" />
                  <svg viewBox="0 0 64 64" width="54" height="54" fill="none">
                    <defs>
                      <linearGradient id="winTrophyGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#fff8d6" />
                        <stop offset="50%" stopColor="#ffd166" />
                        <stop offset="100%" stopColor="#b87e00" />
                      </linearGradient>
                    </defs>
                    <path d="M20 14h24v12c0 8-5.4 14-12 14s-12-6-12-14V14z" fill="url(#winTrophyGrad)" stroke="#7a0b1c" strokeWidth="1.5" />
                    <path d="M20 18h-7c0 7 3.2 11 7.6 11.5M44 18h7c0 7-3.2 11-7.6 11.5" stroke="url(#winTrophyGrad)" strokeWidth="3.2" strokeLinecap="round" />
                    <path d="M32 40v8M23 52h18l-2-4H25l-2 4z" fill="url(#winTrophyGrad)" stroke="#7a0b1c" strokeWidth="1.2" strokeLinejoin="round" />
                  </svg>
                  <span className="win-crest-line" />
                </div>
                <div className="win-name-banner">
                  <div className="win-name-only">{winner.name}</div>
                </div>
              </>
            ) : (
              <>
                <div className="win-face">{face(winner, 190, "4rem", true)}</div>
                <div className="win-num">{label(winner)}</div>
                <div className="win-name">{winner.name}</div>
                <div className="win-rank">{winner.rank || "Civil"}</div>
              </>
            )}
            <div className="win-actions">
              <button className="btn xmas-btn" onClick={() => { closeWin(); setQueued(true); }}>🎁 Girar otra vez</button>
              <button className="btn secondary" onClick={closeWin}>Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
