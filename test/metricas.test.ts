// HU-16: un evento por ronda en el registro y alertas de cuota, sin escrituras de más.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Motor, type Adjunto, type Conexion, type Entorno, type Evento } from '../src/motor.ts';
import { decodificar } from '../public/js/protocolo.js';

class ConexionFalsa implements Conexion {
  private a: Adjunto | null = null;
  enviar(datos: Uint8Array) { decodificar(datos); }
  adjunto() { return this.a ? { ...this.a } : null; }
  guardarAdjunto(a: Adjunto) { this.a = { ...a }; }
}

function crearSala(cuotaDiaria = 100_000) {
  const conexiones: ConexionFalsa[] = [];
  const almacen = new Map<string, unknown>();
  const eventos: Evento[] = [];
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
    aleatorio: (n) => new Uint8Array(n).fill(9),
    registrar: (e) => eventos.push(e),
  };
  const motor = new Motor(entorno, { esperaMs: 1000, cartaMs: 1000, finMs: 1000, graciaMs: 1000, catalogo: 16, cuotaDiaria });
  return {
    motor, eventos,
    async entra(token: string) {
      if (await motor.admitir()) return null;
      const c = new ConexionFalsa();
      conexiones.push(c);
      await motor.conectar(c, token);
      return c;
    },
    async tic() { reloj += 1000; await motor.alarma(); },
  };
}

test('al terminar cada ronda queda un evento con jugadores, cartas y cuota', async () => {
  const sala = crearSala();
  await sala.entra('a'.repeat(32));
  await sala.entra('b'.repeat(32));
  for (let k = 0; k < 20; k++) await sala.tic();
  const ronda = sala.eventos.find((e) => e.evento === 'ronda');
  assert.ok(ronda && ronda.evento === 'ronda');
  assert.equal(ronda.jugadores, 2);
  assert.equal(ronda.cartas, 16);
  assert.equal(ronda.ganadores, 0);
  assert.ok(ronda.duracionS >= 15);
  assert.equal(ronda.cuota.conexiones, 2);
  assert.ok(ronda.cuota.alarmas >= 17, 'cada alarma cuenta para la cuota');
  assert.equal(ronda.cuota.solicitudes, ronda.cuota.conexiones + ronda.cuota.alarmas + ronda.cuota.consultas + Math.ceil(ronda.cuota.mensajes / 20));
});

test('las consultas de rondas pasadas cuentan para la cuota', async () => {
  const sala = crearSala();
  const antes = await sala.motor.solicitudesHoy();
  await sala.motor.contarConsulta();
  assert.equal(await sala.motor.solicitudesHoy(), antes + 1);
});

test('una alerta al cruzar 70% y otra al cruzar 90%, una sola vez cada una', async () => {
  const sala = crearSala(100);
  await sala.entra('a'.repeat(32));
  // Cada alarma suma 1: con 100 de cuota diaria, 95 alarmas cruzan los dos umbrales.
  for (let k = 0; k < 95; k++) await sala.tic();
  const alertas = sala.eventos.filter((e) => e.evento === 'cuota');
  assert.deepEqual(alertas.map((e) => e.evento === 'cuota' && e.umbral), [0.7, 0.9]);
});

test('los rechazos por cuota quedan contados', async () => {
  const sala = crearSala(10);
  for (let i = 0; i < 12; i++) await sala.entra(i.toString(16).padStart(32, '0'));
  for (let k = 0; k < 20; k++) await sala.tic();
  const ronda = sala.eventos.find((e) => e.evento === 'ronda');
  assert.ok(ronda && ronda.evento === 'ronda' && ronda.cuota.rechazos > 0);
});
