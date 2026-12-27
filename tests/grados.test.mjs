import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirGanador, esMilitar, gradoDe } from '../lib/grados.ts';

function scripted(pool, value) {
  let calls = 0;
  const result = elegirGanador(pool, (limit) => {
    calls++;
    assert.equal(limit, pool.length, 'rango del azar debe ser el total de elegibles');
    assert.ok(value >= 0 && value < limit);
    return value;
  });
  assert.equal(calls, pool.length ? 1 : 0);
  return result;
}

test('todos los participantes elegibles (militares, funcionarios y civiles) tienen igual probabilidad 1/N', () => {
  const pool = [
    { id: 'civil', rank: null },
    { id: 'sebin', rank: 'INSPECTOR JEFE' },
    { id: 'coronel', rank: 'CORONEL' },
    { id: 'cn', rank: 'CAPITAN DE NAVIO' },
    { id: 'tcnel', rank: 'TENIENTE CORONEL' },
    { id: 'mg', rank: 'MAYOR GENERAL' },
    { id: 'mayor', rank: 'MAYOR' },
    { id: 'sgto', rank: 'SARGENTO SEGUNDO' },
    { id: 'soldado', rank: 'SOLDADO' },
  ];
  for (let i = 0; i < pool.length; i++) {
    assert.equal(scripted(pool, i)?.id, pool[i].id);
  }
});

test('devuelve null cuando no hay candidatos elegibles', () => {
  assert.equal(scripted([], 0), null);
});

test('reconoce grados FANB incluyendo Soldado y Slddo., y no clasifica SEBIN ni civil como grado militar', () => {
  assert.equal(gradoDe('Soldado')?.n, 17);
  assert.equal(gradoDe('SLDDO.')?.n, 17);
  assert.equal(gradoDe('1ER TENIENTE')?.n, 8);
  assert.equal(gradoDe('Capitán de Navío')?.n, 4);
  assert.equal(gradoDe('Coronel EJ')?.n, 4);
  assert.equal(esMilitar('SOLDADO'), true);
  assert.equal(esMilitar(null), false);
  assert.equal(gradoDe(null), null);
  assert.equal(gradoDe('INSPECTOR JEFE'), null);
});
