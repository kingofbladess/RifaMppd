import "server-only";
import { readStorageJson, writeStorageJson } from "@/lib/storage-json";
import { normalizeWheelSpeed, type WheelSpeedLevel } from "@/lib/wheel-speed";

// Estado compartido de la ruleta para la TV espejo (sin tablas nuevas): un JSON pequeño en el bucket privado.
// Guarda a qué ganador le cerró el cartel el admin y la velocidad elegida, para que la TV se sincronice igual.
const PATH = "_estado/ruleta.json";
export type WheelState = { closed: string | null; at: string; speed?: WheelSpeedLevel };

export async function readWheelState(): Promise<WheelState | null> {
  try {
    return await readStorageJson<WheelState>(PATH);
  } catch {
    return null;
  }
}

export async function writeWheelState(state: WheelState) {
  let speed = state.speed;
  if (speed === undefined) {
    const cur = await readWheelState();
    if (cur?.speed !== undefined) speed = normalizeWheelSpeed(cur.speed);
  } else {
    speed = normalizeWheelSpeed(speed);
  }
  await writeStorageJson(PATH, { ...state, ...(speed !== undefined ? { speed } : {}) });
}

export async function writeWheelSpeed(speed: unknown): Promise<WheelSpeedLevel> {
  const normalized = normalizeWheelSpeed(speed);
  const cur = await readWheelState();
  await writeStorageJson(PATH, {
    closed: cur?.closed ?? null,
    at: new Date().toISOString(),
    speed: normalized,
  });
  return normalized;
}
