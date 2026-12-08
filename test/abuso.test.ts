// HU-14 · T-14.2: límites por conexión. Mensajes malformados y ráfagas cierran la conexión.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIERRE_ABUSO, CUBETA_MENSAJES, Motor, type Adjunto, type Conexion, type Entorno } from '../src/motor.ts';
import { T, codificarCarta, codificarElijo, codificarMiEstado, decodificar } from '../public/js/protocolo.js';

class ConexionFalsa implements Conexion {
  recibidos: any[] = [];
  cierre: { codigo: number; razon: string } | null = null;
  private a: Adjunto | null = null;
  enviar(datos: Uint8Array) { this.recibidos.push(decodificar(datos)); }
  adjunto() { return this.a ? { ...this.a } : null; }
  guardarAdjunto(a: Adjunto) { this.a = { ...a }; }
  cerrar(codigo: number, razon: string) { this.cierre = { codigo, razon }; }
  ultimo(tipo: number) { return [...this.recibidos].reverse().find((m) => m.tipo === tipo); }
}

function crearSala() {
  const conexiones: ConexionFalsa[] = [];
  const almacen = new Map<string, unknown>();
  let reloj = Date.UTC(2026, 11, 8, 12, 0, 0);
  const entorno: Entorno = {
    conexiones: () => conexiones,
    programarAlarma: async () => {},
    hayAlarma: async () => true,
    leer: async (k) => structuredClone(almacen.get(k)) as any,
    escribir: async (k, v) => { almacen.set(k, structuredClone(v)); },
    borrarPrefijo: async (p) => { for (const k of [...almacen.keys()]) if (k.startsWith(p)) almacen.delete(k); },
    leerPrefijo: async (p) => new Map([...almacen].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k, structuredClone(v)])) as any,
    ahora: () => reloj,
    aleatorio: (n) => new Uint8Array(n).fill(7),
  };
  const motor = new Motor(entorno, { esperaMs: 10000, cartaMs: 1000, finMs: 1000, catalogo: 16 });
  return {
    motor,
    async entra(token: string) {
      const c = new ConexionFalsa();
      conexiones.push(c);
      await motor.conectar(c, token);
      return c;
    },
    avanzar(ms: number) { reloj += ms; },
  };
}

const TOKEN = 'c'.repeat(32);

test('un mensaje que no se entiende cierra la conexión', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  await sala.motor.mensaje(c, new Uint8Array([0xee, 1, 2, 3]));
  assert.deepEqual(c.cierre, { codigo: CIERRE_ABUSO, razon: 'mensaje no válido' });
});

test('un mensaje vacío cierra la conexión', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  await sala.motor.mensaje(c, new Uint8Array(0));
  assert.equal(c.cierre?.codigo, CIERRE_ABUSO);
});

test('un jugador no puede mandar mensajes que solo manda la sala', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  await sala.motor.mensaje(c, codificarCarta(1, 1, 5));
  assert.deepEqual(c.cierre, { codigo: CIERRE_ABUSO, razon: 'mensaje no válido' });
});

test('los mensajes normales de un jugador no cierran nada', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  const ronda = c.ultimo(T.ESTADO).ronda;
  await sala.motor.mensaje(c, codificarElijo(ronda, 1));
  await sala.motor.mensaje(c, codificarMiEstado(14));
  await sala.motor.mensaje(c, codificarElijo(ronda, 2));
  assert.equal(c.cierre, null);
  assert.equal(c.ultimo(T.ELECCION).indice, 2);
});

test(`una ráfaga de más de ${CUBETA_MENSAJES} mensajes cierra la conexión`, async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  const ronda = c.ultimo(T.ESTADO).ronda;
  for (let i = 0; i < CUBETA_MENSAJES; i++) await sala.motor.mensaje(c, codificarElijo(ronda, i % 3));
  assert.equal(c.cierre, null, 'los primeros caben en la cubeta');
  await sala.motor.mensaje(c, codificarElijo(ronda, 0));
  assert.deepEqual(c.cierre, { codigo: CIERRE_ABUSO, razon: 'demasiados mensajes' });
});

test('la cubeta se rellena con el tiempo: un jugador que cambia de carta seguido no queda fuera', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN);
  const ronda = c.ultimo(T.ESTADO).ronda;
  // Tres cambios por segundo durante nueve segundos: más de 20 en total, pero a ritmo humano.
  for (let i = 0; i < 27; i++) {
    await sala.motor.mensaje(c, codificarElijo(ronda, i % 3));
    sala.avanzar(334);
  }
  assert.equal(c.cierre, null);
});
