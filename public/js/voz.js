// Voz del gritón: reproduce las líneas grabadas por el bus de voz de audio.js.
//
// Formato: Opus pesa menos, pero Safari en iPhone no siempre lo decodifica. La primera vez
// se prueba Opus con la línea más corta; si falla, se usa MP3 el resto de la visita.
// Las líneas se bajan sin decodificar en cuanto despierta el audio, para que el service worker
// las guarde y la voz funcione sin internet; se decodifican al momento de decirlas, y solo
// se quedan en memoria las más recientes (decodificadas pesan mucho más que el archivo).

import { agacharMusica, alCambiar, busDeVoz, preferencias } from './audio.js';
import { LINEAS } from './voz-lineas.js';
import { ENTRADA_S, PAUSA_S, archivoDe, debeHablar, existe } from './voz-logica.js';

const EN_MEMORIA = 24;
const PRUEBA = 'GRI-02';

/** @type {Promise<'opus' | 'mp3' | null> | null} */
let formato = null;
/** @type {Map<string, Promise<AudioBuffer | null>>} */
const buffers = new Map();
/** @type {AudioBufferSourceNode[]} */
let sonando = [];
let turno = 0;
let precargado = false;

/** @param {BaseAudioContext} ctx @param {string} url */
async function decodificar(ctx, url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return ctx.decodeAudioData(await r.arrayBuffer());
}

/** @param {BaseAudioContext} ctx */
function elegirFormato(ctx) {
  formato ??= (async () => {
    for (const f of /** @type {const} */ (['opus', 'mp3'])) {
      try {
        await decodificar(ctx, archivoDe(PRUEBA, f));
        return f;
      } catch {
        // Este navegador no decodifica el formato: se prueba el siguiente.
      }
    }
    return null;
  })();
  return formato;
}

/** Baja todas las líneas una por una, sin decodificarlas, para tenerlas sin internet. */
async function precargar(/** @type {'opus' | 'mp3'} */ f) {
  if (precargado) return;
  precargado = true;
  for (const id of Object.keys(LINEAS)) {
    try {
      await fetch(archivoDe(id, f));
    } catch {
      return; // Sin internet: se intentará de nuevo en otra visita.
    }
  }
}

/** @param {BaseAudioContext} ctx @param {'opus' | 'mp3'} f @param {string} id */
function buffer(ctx, f, id) {
  let b = buffers.get(id);
  if (b) {
    // Al usarla pasa al final: las que llevan más tiempo sin sonar salen primero.
    buffers.delete(id);
  } else {
    b = decodificar(ctx, archivoDe(id, f)).catch(() => null);
  }
  buffers.set(id, b);
  while (buffers.size > EN_MEMORIA) buffers.delete(/** @type {string} */ (buffers.keys().next().value));
  return b;
}

/** Hasta cuándo (reloj del audio) tiene algo agendado el gritón. */
let fin = 0;
/** Las líneas se agendan en orden de llegada, aunque una se decodifique antes que otra. */
let cadena = Promise.resolve();
/** Un aviso que tendría que esperar más que esto ya llegaría tarde: se omite. */
const ESPERA_MAX_S = 2;

/** Calla lo que esté diciendo el gritón (al apagar la voz o silenciar todo). */
export function callar() {
  turno += 1;
  fin = 0;
  for (const s of sonando) {
    try { s.stop(); } catch { /* ya había terminado */ }
  }
  sonando = [];
}

/**
 * Dice varias líneas seguidas, después de lo que el gritón ya esté diciendo: nunca lo corta.
 * La sala alarga cada carta lo que haga falta para que su canto quepa (msDeCarta), así que
 * una carta nueva solo espera unos instantes si la anterior empezó tarde.
 * @param {string[]} ids
 * @param {{ entrada?: number, carta?: boolean }} [op]
 *   entrada: segundos de espera antes de empezar; carta: es el canto de una carta, que
 *   nunca se omite (los demás avisos sí, si llegarían tarde)
 */
export function decir(ids, op = {}) {
  const lista = ids.filter(existe);
  if (!lista.length || !debeHablar(preferencias())) return cadena;
  const bus = busDeVoz();
  if (!bus) return cadena;
  const ctx = bus.context;
  const mio = turno;
  // Se baja y decodifica de inmediato; solo el agendado espera su turno.
  const preparar = (async () => {
    const f = await elegirFormato(ctx);
    if (!f) return [];
    precargar(f);
    return Promise.all(lista.map((id) => buffer(ctx, f, id)));
  })();
  const agendar = async () => {
    const listos = await preparar;
    if (mio !== turno || !debeHablar(preferencias())) return;
    const ahora = ctx.currentTime;
    if (!op.carta && fin - ahora > ESPERA_MAX_S) return;
    let t = Math.max(ahora + (op.entrada ?? 0.05), fin + PAUSA_S);
    for (const b of listos) {
      if (!b) continue;
      const fuente = ctx.createBufferSource();
      fuente.buffer = b;
      fuente.connect(bus);
      fuente.onended = () => { sonando = sonando.filter((x) => x !== fuente); };
      fuente.start(t);
      sonando.push(fuente);
      t += b.duration + PAUSA_S;
    }
    fin = t - PAUSA_S;
    // La música baja mientras habla el gritón, para que se le entienda.
    agacharMusica(fin - ahora);
  };
  cadena = cadena.then(agendar, agendar);
  return cadena;
}

/**
 * Lo que canta al salir una carta: espera a que suene la campanita.
 * @param {string[]} ids
 */
export function cantar(ids) {
  return decir(ids, { entrada: ENTRADA_S, carta: true });
}

alCambiar((p) => {
  if (!debeHablar(p)) callar();
});
