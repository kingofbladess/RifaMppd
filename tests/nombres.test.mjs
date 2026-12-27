import test from "node:test";
import assert from "node:assert/strict";
import {
  claveNombre,
  combinarNombres,
  detectarColumnaNombre,
  elegirNombre,
  esNombreId,
  limpiarNombre,
  nombreId,
  parsearNombresTexto,
  revisarNombresFilas,
  validarNombres,
} from "../lib/nombres.ts";
import { homeFor } from "../lib/session.ts";

test("limpiarNombre y nombreId son deterministas y normalizan acentos/mayúsculas", () => {
  assert.equal(limpiarNombre("  1.   Ana   Velázquez  "), "Ana Velázquez");
  assert.equal(limpiarNombre("12)\tJosé Ramós"), "José Ramós");
  assert.equal(claveNombre("MARÍA   GÓMEZ"), "maria gomez");
  assert.equal(nombreId("María Gómez"), nombreId("maria gomez"));
  assert.equal(esNombreId(nombreId("Ana Velázquez")), true);
  assert.equal(esNombreId("cad-123456"), false);
  assert.equal(esNombreId("550e8400-e29b-41d4-a716-446655440000"), false);
});

test("parsearNombresTexto quita numeración, ignora vacíos, deduplica y cuenta inválidas", () => {
  const texto = `
    1. Ana Velázquez
    
    2) Mayerlin Quintero
    ana velazquez
    X
    3 - Ubaldo Rodríguez
  `;
  const r = parsearNombresTexto(texto);
  assert.deepEqual(
    r.items.map((i) => i.nombre),
    ["Ana Velázquez", "Mayerlin Quintero", "Ubaldo Rodríguez"],
  );
  assert.equal(r.duplicados, 1);
  assert.equal(r.invalidas, 1);
});

test("detectarColumnaNombre encuentra encabezado o deduce columna tras índice numérico", () => {
  const conEncabezado = [
    ["LISTADO GENERAL"],
    ["N°", "NOMBRE Y APELLIDO"],
    [1, "Ana Velázquez"],
  ];
  assert.deepEqual(detectarColumnaNombre(conEncabezado), {
    columna: 1,
    encabezado: true,
    inicio: 1,
  });

  const sinEncabezado = [
    [1, "Ana Velázquez"],
    [2, "Mayerlin Quintero"],
  ];
  assert.deepEqual(detectarColumnaNombre(sinEncabezado), {
    columna: 1,
    encabezado: false,
    inicio: 0,
  });
});

test("revisarNombresFilas deduplica y marca filas inválidas", () => {
  const rows = [
    ["N°", "Nombre"],
    [1, "Carlos Ortiz"],
    [2, "carlos ortíz"],
    [3, "A"],
    ["", ""],
    [4, "Luis Ortuño"],
  ];
  const r = revisarNombresFilas(rows, 1, true);
  assert.deepEqual(r.items.map((i) => i.nombre), ["Carlos Ortiz", "Luis Ortuño"]);
  assert.equal(r.repetidos, 1);
  assert.deepEqual(r.invalidas, [4]);
});

test("combinarNombres y validarNombres preservan orden y evitan duplicados", () => {
  const iniciales = validarNombres(["Ana Velázquez", { nombre: "Carlos Ortiz" }, "ana velazquez"]);
  assert.equal(iniciales.length, 2);

  const nuevos = validarNombres(["Carlos Ortiz", "Luis Ortuño"]);
  const merged = combinarNombres(iniciales, nuevos);
  assert.deepEqual(
    merged.lista.map((i) => i.nombre),
    ["Ana Velázquez", "Carlos Ortiz", "Luis Ortuño"],
  );
  assert.equal(merged.agregados, 1);
  assert.equal(merged.repetidos, 1);

  assert.throws(() => validarNombres([]), /vacía/);
});

test("elegirNombre selecciona con igual probabilidad y devuelve null en lista vacía", () => {
  const pool = ["A", "B", "C"];
  assert.equal(elegirNombre([], () => 0), null);
  assert.equal(elegirNombre(pool, () => 0), "A");
  assert.equal(elegirNombre(pool, () => 2), "C");
});

test("homeFor envía al rol nombres directamente a la ruleta", () => {
  assert.equal(homeFor("admin"), "/admin");
  assert.equal(homeFor("tv"), "/ruleta");
  assert.equal(homeFor("nombres"), "/ruleta");
  assert.equal(homeFor("ruleta"), "/ruleta");
  assert.equal(homeFor("operator"), "/registro");
});
