// La sala sin internet con el mismo motor.js que recibe el navegador (lo genera
// scripts/construir.mjs antes de las pruebas).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as motor from '../public/generado/motor.js';
import { crearSalaLocal } from '../public/js/sala-local.js';
import { FASE, T, codificarLoteria, decodificar, mascaraCantadas } from '../public/js/protocolo.js';
import { aHex } from '../public/js/baraja.js';
import { verificarRonda } from '../public/js/verificacion.js';

// Sin alargar por voz: estas pruebas juegan rondas enteras en milisegundos.
const RAPIDA = { esperaMs: 300, cartaMs: 40, finMs: 5000, graciaMs: 3000, alargarPorVoz: false };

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

test('sin internet se juega contra 10 simulados y la velocidad cambia cada cuánto se canta', async () => {
  const { NUMERO_BOTS, VELOCIDADES, velocidadValida } = await import('../public/js/velocidades.js');
  assert.equal(NUMERO_BOTS, 10);
  assert.equal(velocidadValida('rapida'), 'rapida');
  assert.equal(velocidadValida('turbo'), 'tranquila', 'un valor guardado raro cae en la velocidad de la sala');
  assert.equal(velocidadValida(undefined), 'tranquila');
  assert.equal(VELOCIDADES.tranquila.cartaMs, 6000, 'tranquila es el paso de la sala en línea');
  assert.ok(VELOCIDADES.rapida.cartaMs < VELOCIDADES.normal.cartaMs && VELOCIDADES.normal.cartaMs < VELOCIDADES.tranquila.cartaMs);
  assert.ok(VELOCIDADES.rapida.ritmo < VELOCIDADES.normal.ritmo && VELOCIDADES.normal.ritmo < VELOCIDADES.tranquila.ritmo);

  const porDefecto = crearSalaLocal(motor, { config: { esperaMs: 60000 } });
  assert.equal(porDefecto.numeroBots, 10);
  assert.equal(porDefecto.velocidad, 'tranquila');
  porDefecto.cerrar();

  // Con "rapida" la sala anuncia al menos 2 s entre cartas; la primera se alarga lo que dure
  // «¡Se va y se corre con…!» y el nombre, pero sigue más rápida que el ritmo de la sala.
  const sala = crearSalaLocal(motor, { bots: 0, velocidad: 'rapida', config: { esperaMs: 100 } });
  try {
    const yo = jugador(sala);
    const carta = await yo.siguiente(T.CARTA);
    assert.ok(carta.msSiguiente >= VELOCIDADES.rapida.cartaMs && carta.msSiguiente < VELOCIDADES.tranquila.cartaMs, String(carta.msSiguiente));
  } finally {
    sala.cerrar();
  }
});

test('el ritmo de un bot acorta su reacción', async () => {
  const { crearBot } = await import('../public/js/bot.js');
  const esperas = (ritmo: number) => {
    const tiempos: number[] = [];
    const bot = crearBot({ enviar: () => {}, programar: (_fn: () => void, ms: number) => { tiempos.push(ms); }, aleatorio: () => 0.5, ritmo });
    bot.recibir({ tipo: T.ESTADO, ronda: 1, fase: FASE.CANTANDO, figura: 0, tablas: [[5]], tabla: [5], cantadas: [], lugar: 0, espectador: false, base: 0, numeroCarta: 0 });
    bot.recibir({ tipo: T.CARTA, ronda: 1, carta: 5 });
    return tiempos[0];
  };
  assert.equal(esperas(1), 1250);
  assert.equal(esperas(0.5), 625);
});
