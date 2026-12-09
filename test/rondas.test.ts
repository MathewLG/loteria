// Registro de rondas pasadas en la sala, sin R2 (HU-10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { almacenEnMemoria, claveDe, guardarEnSala, leerDeSala, pedidoDe, RONDAS_RECIENTES } from '../src/rondas.ts';
import type { RegistroRonda } from '../src/motor.ts';

const FIN = Date.UTC(2026, 11, 9, 18, 30, 0);
const ronda = (n: number): RegistroRonda => ({
  ronda: n, huella: n.toString(16).padStart(64, '0'), semilla: 'ab'.repeat(32),
  cantadas: [3, 1, 2], ganadores: n % 4, inicio: FIN - 300000, fin: FIN + n * 1000,
});
const leer = async (almacen: ReturnType<typeof almacenEnMemoria>, pedido: string) => {
  const r = await leerDeSala(almacen, pedido);
  return { status: r.status, cuerpo: (await r.json()) as any };
};

test('sin rondas: recientes vacía y última no encontrada', async () => {
  const a = almacenEnMemoria();
  assert.deepEqual(await leer(a, 'recientes'), { status: 200, cuerpo: [] });
  assert.equal((await leer(a, 'ultima')).status, 404);
});

test('guarda una ronda y la devuelve por clave y como última', async () => {
  const a = almacenEnMemoria();
  await guardarEnSala(a, ronda(7));
  const clave = claveDe(ronda(7));
  assert.match(clave, /^2026-12-09\/7-00000000$/);
  const porClave = await leer(a, clave);
  assert.equal(porClave.status, 200);
  assert.equal(porClave.cuerpo.ronda, 7);
  assert.equal(porClave.cuerpo.clave, clave);
  assert.deepEqual(porClave.cuerpo.cantadas, [3, 1, 2]);
  assert.equal((await leer(a, 'ultima')).cuerpo.ronda, 7);
});

test(`recientes da las ${RONDAS_RECIENTES} más nuevas primero`, async () => {
  const a = almacenEnMemoria();
  for (let n = 1; n <= 30; n++) await guardarEnSala(a, ronda(n));
  const { cuerpo } = await leer(a, 'recientes');
  assert.equal(cuerpo.length, RONDAS_RECIENTES);
  assert.equal(cuerpo[0].ronda, 30);
  assert.equal(cuerpo.at(-1).ronda, 30 - RONDAS_RECIENTES + 1);
  assert.equal((await leer(a, 'ultima')).cuerpo.ronda, 30);
});

test('pasando el máximo, borra las más viejas', async () => {
  const a = almacenEnMemoria();
  for (let n = 1; n <= 8; n++) await guardarEnSala(a, ronda(n), 5);
  assert.equal((await leer(a, claveDe(ronda(3)))).status, 404);
  assert.equal((await leer(a, claveDe(ronda(4)))).status, 200);
  // 5 rondas más el índice: no quedan filas sueltas.
  assert.equal(a.filas.size, 6);
});

test('pedidoDe acepta solo lo que existe', () => {
  const p = (ruta: string) => pedidoDe(new URL(`https://x.test/api/rondas/${ruta}`));
  assert.equal(p('ultima'), 'ultima');
  assert.equal(p('recientes'), 'recientes');
  assert.equal(p('2026-12-09%2F7-00000000'), '2026-12-09/7-00000000');
  assert.equal(p('2026-12-09/7-00000000'), '2026-12-09/7-00000000');
  assert.equal(p('../estado'), null);
  assert.equal(p('%E0%A4%A'), null);
});
