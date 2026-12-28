import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WHEEL_SPEED,
  normalizeWheelSpeed,
  wheelSpeedConfig,
} from "../lib/wheel-speed.ts";

test("normalizeWheelSpeed acepta 1..5, redondea, acota y usa 3 por defecto", () => {
  assert.equal(normalizeWheelSpeed(1), 1);
  assert.equal(normalizeWheelSpeed(2), 2);
  assert.equal(normalizeWheelSpeed(3), 3);
  assert.equal(normalizeWheelSpeed(4), 4);
  assert.equal(normalizeWheelSpeed(5), 5);
  assert.equal(normalizeWheelSpeed(0), 1);
  assert.equal(normalizeWheelSpeed(-4), 1);
  assert.equal(normalizeWheelSpeed(99), 5);
  assert.equal(normalizeWheelSpeed(2.6), 3);
  assert.equal(normalizeWheelSpeed("4"), 4);
  assert.equal(normalizeWheelSpeed("abc"), DEFAULT_WHEEL_SPEED);
  assert.equal(normalizeWheelSpeed(""), DEFAULT_WHEEL_SPEED);
  assert.equal(normalizeWheelSpeed(null), DEFAULT_WHEEL_SPEED);
  assert.equal(normalizeWheelSpeed(undefined), DEFAULT_WHEEL_SPEED);
  assert.equal(normalizeWheelSpeed(NaN), DEFAULT_WHEEL_SPEED);
});

test("wheelSpeedConfig reduce duraciones de forma estricta de nivel 1 a 5", () => {
  const levels = [1, 2, 3, 4, 5].map((l) => wheelSpeedConfig(l));
  for (let i = 0; i < levels.length; i++) {
    assert.ok(levels[i].turns > 0);
    assert.ok(levels[i].mirrorTurns > 0);
    assert.ok(levels[i].preOmega > 0);
    assert.ok(levels[i].minDecelMs > 0 && levels[i].minDecelMs <= levels[i].decelMs);
    if (i > 0) {
      assert.ok(levels[i].decelMs < levels[i - 1].decelMs);
      assert.ok(levels[i].mirrorMs < levels[i - 1].mirrorMs);
      assert.ok(levels[i].preOmega > levels[i - 1].preOmega);
    }
  }
});
