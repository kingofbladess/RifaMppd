export type WheelSpeedLevel = 1 | 2 | 3 | 4 | 5;

export type WheelSpeedConfig = {
  level: WheelSpeedLevel;
  label: string;
  decelMs: number;
  minDecelMs: number;
  mirrorMs: number;
  turns: number;
  mirrorTurns: number;
  preOmega: number;
  revealMs: number;
};

export const DEFAULT_WHEEL_SPEED: WheelSpeedLevel = 3;

export const WHEEL_SPEEDS: Record<WheelSpeedLevel, WheelSpeedConfig> = {
  1: { level: 1, label: "Muy lento", decelMs: 11200, minDecelMs: 8000, mirrorMs: 10200, turns: 6, mirrorTurns: 5, preOmega: 6.0, revealMs: 550 },
  2: { level: 2, label: "Lento", decelMs: 9200, minDecelMs: 6600, mirrorMs: 8200, turns: 5, mirrorTurns: 4, preOmega: 7.5, revealMs: 450 },
  3: { level: 3, label: "Normal", decelMs: 7400, minDecelMs: 5600, mirrorMs: 6600, turns: 4, mirrorTurns: 3, preOmega: 9.0, revealMs: 350 },
  4: { level: 4, label: "Rápido", decelMs: 4400, minDecelMs: 2600, mirrorMs: 3600, turns: 3, mirrorTurns: 2, preOmega: 11.0, revealMs: 250 },
  5: { level: 5, label: "Turbo", decelMs: 2400, minDecelMs: 1400, mirrorMs: 1900, turns: 2, mirrorTurns: 2, preOmega: 13.5, revealMs: 200 },
};

export function normalizeWheelSpeed(value: unknown): WheelSpeedLevel {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(num)) return DEFAULT_WHEEL_SPEED;
  const rounded = Math.round(num);
  if (rounded < 1) return 1;
  if (rounded > 5) return 5;
  return rounded as WheelSpeedLevel;
}

export function wheelSpeedConfig(value: unknown): WheelSpeedConfig {
  return WHEEL_SPEEDS[normalizeWheelSpeed(value)];
}
