// T-02.2: la hora de la sala con cada carta, solo para quien la pide (reloj=1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Motor, origenDe, type Adjunto, type Conexion, type Entorno } from '../src/motor.ts';
import { T, codificarCarta, codificarReloj, decodificar } from '../public/js/protocolo.js';

class ConexionFalsa implements Conexion {
  recibidos: any[] = [];
  bytes: number[] = [];
  private a: Adjunto | null = null;
  enviar(datos: Uint8Array) { this.recibidos.push(decodificar(datos)); this.bytes.push(datos.length); }
  adjunto() { return this.a ? { ...this.a } : null; }
  guardarAdjunto(a: Adjunto) { this.a = { ...a }; }
}

function crearSala() {
  const conexiones: ConexionFalsa[] = [];
  const almacen = new Map<string, unknown>();
  let reloj = Date.UTC(2026, 11, 9, 12, 0, 0);
  let alarma = false;
  const entorno: Entorno = {
    conexiones: () => conexiones,
    programarAlarma: async () => { alarma = true; },
    hayAlarma: async () => alarma,
    leer: async (k) => structuredClone(almacen.get(k)) as any,
    escribir: async (k, v) => { almacen.set(k, structuredClone(v)); },
    borrarPrefijo: async (p) => { for (const k of [...almacen.keys()]) if (k.startsWith(p)) almacen.delete(k); },
    leerPrefijo: async (p) => new Map([...almacen].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k, structuredClone(v)])) as any,
    ahora: () => reloj,
    aleatorio: (n) => new Uint8Array(n).fill(3),
  };
  const motor = new Motor(entorno, { esperaMs: 1000, cartaMs: 1000, finMs: 1000, graciaMs: 1000, catalogo: 16 });
  return {
    motor,
    get reloj() { return reloj; },
    async entra(query = '') {
      const c = new ConexionFalsa();
      conexiones.push(c);
      await motor.conectar(c, 'd'.repeat(32), undefined, origenDe(new URL(`https://x.test/ws?${query}`)));
      return c;
    },
    async tic() { reloj += 1000; await motor.alarma(); },
  };
}

test('RELOJ se codifica en 12 bytes y la carta sigue en 6', () => {
  const ms = Date.UTC(2026, 11, 9, 12, 0, 0, 123);
  const b = codificarReloj(815, 54, ms);
  assert.equal(b.length, 12);
  assert.deepEqual(decodificar(b), { tipo: T.RELOJ, ronda: 815, indice: 54, ms });
  assert.equal(codificarCarta(815, 54, 7, 6000).length, 6);
  assert.equal(decodificar(b.slice(0, 11)), null);
});

test('solo quien conecta con reloj=1 recibe la hora de la sala, después de cada carta', async () => {
  const sala = crearSala();
  const jugador = await sala.entra();
  const medidor = await sala.entra('reloj=1');
  await sala.tic(); // empieza a cantar
  await sala.tic();
  assert.ok(!jugador.recibidos.some((m) => m?.tipo === T.RELOJ), 'el jugador no recibe nada de más');
  const cartas = medidor.recibidos.filter((m) => m?.tipo === T.CARTA);
  const relojes = medidor.recibidos.filter((m) => m?.tipo === T.RELOJ);
  assert.ok(cartas.length >= 1);
  assert.equal(relojes.length, cartas.length);
  const i = medidor.recibidos.findIndex((m) => m?.tipo === T.CARTA);
  assert.equal(medidor.recibidos[i + 1].tipo, T.RELOJ, 'la hora llega justo después de su carta');
  assert.equal(relojes.at(-1).indice, cartas.at(-1).indice);
  assert.equal(relojes.at(-1).ms, sala.reloj);
});

test('quien pidió la hora la sigue recibiendo en la ronda siguiente', async () => {
  const sala = crearSala();
  const medidor = await sala.entra('reloj=1');
  for (let k = 0; k < 40; k++) await sala.tic(); // termina la primera ronda y empieza otra
  const rondas = new Set(medidor.recibidos.filter((m) => m?.tipo === T.RELOJ).map((m) => m.ronda));
  assert.ok(rondas.size >= 2, `recibió RELOJ en ${rondas.size} ronda(s)`);
});
