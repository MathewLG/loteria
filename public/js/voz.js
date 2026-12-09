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

/** Calla lo que esté diciendo el gritón. */
export function callar() {
  turno += 1;
  for (const s of sonando) {
    try { s.stop(); } catch { /* ya había terminado */ }
  }
  sonando = [];
}

/**
 * Dice varias líneas seguidas. Una carta nueva interrumpe lo anterior; los demás avisos
 * también, porque cada uno describe lo que acaba de pasar y el anterior ya no importa.
 * @param {string[]} ids
 * @param {{ entrada?: number }} [op]  segundos de espera antes de empezar
 */
export async function decir(ids, op = {}) {
  callar();
  const lista = ids.filter(existe);
  if (!lista.length || !debeHablar(preferencias())) return;
  const bus = busDeVoz();
  if (!bus) return;
  const ctx = bus.context;
  const mio = turno;
  const f = await elegirFormato(ctx);
  if (!f || mio !== turno) return;
  precargar(f);
  const listos = await Promise.all(lista.map((id) => buffer(ctx, f, id)));
  if (mio !== turno || !debeHablar(preferencias())) return;
  let t = ctx.currentTime + (op.entrada ?? 0.05);
  for (const b of listos) {
    if (!b) continue;
    const fuente = ctx.createBufferSource();
    fuente.buffer = b;
    fuente.connect(bus);
    fuente.start(t);
    sonando.push(fuente);
    t += b.duration + PAUSA_S;
  }
  // La música baja mientras habla el gritón, para que se le entienda.
  agacharMusica(t - ctx.currentTime);
}

/**
 * Lo que canta al salir una carta: espera a que suene la campanita.
 * @param {string[]} ids
 */
export function cantar(ids) {
  return decir(ids, { entrada: ENTRADA_S });
}

alCambiar((p) => {
  if (!debeHablar(p)) callar();
});
