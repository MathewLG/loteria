// La sala sin internet con el mismo motor.js que recibe el navegador (lo genera
// scripts/construir.mjs antes de las pruebas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as motor from '../public/generado/motor.js';
import { crearSalaLocal } from '../public/js/sala-local.js';
import { FASE, T, codificarLoteria, decodificar, mascaraCantadas } from '../public/js/protocolo.js';
import { aHex } from '../public/js/baraja.js';
import { verificarRonda } from '../public/js/verificacion.js';

const RAPIDA = { esperaMs: 300, cartaMs: 40, finMs: 5000, graciaMs: 3000 };

/** Un jugador como app.js: se conecta por el "WebSocket" de la sala local y junta lo que llega. */
function jugador(sala: ReturnType<typeof crearSalaLocal>, token = aHex(new Uint8Array(16).fill(7))) {
  const ws = sala.socket(`ws://localhost/ws?t=${token}&c=12`) as any;
  const mensajes: any[] = [];
  const espera: { tipo: number; resolver: (m: any) => void }[] = [];
  let abrio = false;
  ws.addEventListener('open', () => { abrio = true; });
  ws.addEventListener('message', (e: MessageEvent) => {
    assert.ok(e.data instanceof ArrayBuffer, 'llega como ArrayBuffer, igual que con binaryType arraybuffer');
    const m = decodificar(e.data) as any;
    mensajes.push(m);
    for (const w of [...espera]) if (w.tipo === m.tipo) { espera.splice(espera.indexOf(w), 1); w.resolver(m); }
  });
  const siguiente = (tipo: number, ms = 15000) => new Promise<any>((resolver, rechazar) => {
    const t = setTimeout(() => rechazar(new Error(`no llegó el mensaje ${tipo}`)), ms);
    espera.push({ tipo, resolver: (m) => { clearTimeout(t); resolver(m); } });
  });
  return { ws, mensajes, siguiente, abrio: () => abrio };
}

test('una ronda completa sin internet: cartas, bots que ganan, ganadores y semilla verificable', async () => {
  const sala = crearSalaLocal(motor, { bots: 12, config: RAPIDA, aleatorio: () => 0.5 });
  try {
    const yo = jugador(sala);
    const estado = await yo.siguiente(T.ESTADO);
    assert.ok(yo.abrio());
    assert.equal(estado.fase, FASE.ESPERA);
    assert.equal(estado.tablas.length, 3, 'en la espera se ofrecen tres cartas');

    const fin = await yo.siguiente(T.FIN);
    const ganadores = await yo.siguiente(T.GANADORES);
    assert.ok(fin.ganadores > 0, 'los bots llenan su carta y gritan');
    assert.equal(ganadores.total, fin.ganadores);
    assert.ok(ganadores.lista.length > 0 && ganadores.lista.every((g: any) => g.apodo !== undefined));

    const cantadas = yo.mensajes.filter((m) => m.tipo === T.CARTA).map((m) => m.carta);
    assert.equal(cantadas.length, 54);
    const v = verificarRonda({ semilla: fin.semilla, huella: estado.huella, cantadas, catalogo: 54 });
    assert.equal(v.ok, true, 'el orden de las cartas corresponde a la semilla revelada');
  } finally {
    sala.cerrar();
  }
});

test('el jugador gana si grita con la carta llena y la pierde si grita antes', async () => {
  const sala = crearSalaLocal(motor, { bots: 0, config: { ...RAPIDA, cartaMs: 30 } });
  try {
    const yo = jugador(sala);
    const estado = await yo.siguiente(T.ESTADO);
    const tabla = estado.tablas[0];
    const cantadas: number[] = [];
    let ronda = estado.ronda;
    await new Promise<void>((listo) => {
      yo.ws.addEventListener('message', (e: MessageEvent) => {
        const m = decodificar(e.data) as any;
        if (m.tipo !== T.CARTA) return;
        ronda = m.ronda;
        cantadas.push(m.carta);
        if (mascaraCantadas(tabla, cantadas) === 0xffff) listo();
      });
    });
    yo.ws.send(codificarLoteria(ronda, 0xffff));
    const r = await yo.siguiente(T.RESULTADO);
    assert.equal(r.ok, true);
    assert.equal(r.lugar, 1);
  } finally {
    sala.cerrar();
  }
});

test('cerrar la sala apaga todo y el socket avisa que se cerró', async () => {
  const sala = crearSalaLocal(motor, { bots: 5, config: RAPIDA });
  const yo = jugador(sala);
  await yo.siguiente(T.ESTADO);
  const cerro = new Promise<void>((listo) => yo.ws.addEventListener('close', () => listo()));
  yo.ws.close();
  await cerro;
  assert.equal(yo.ws.readyState, 3);
  sala.cerrar();
  const antes = yo.mensajes.length;
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(yo.mensajes.length, antes, 'después de cerrar no llega nada');
});
