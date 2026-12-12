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
/** Lo agendado y cuándo empieza (reloj del audio). @type {{ fuente: AudioBufferSourceNode, inicio: number }[]} */
let sonando = [];
/** Cuenta las cartas pedidas: si ya salió otra, la anterior que no ha empezado no se canta. */
let cartas = 0;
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
/**
 * Una carta que tendría que esperar más que esto va desfasada (el teléfono se durmió o la app
 * estuvo en segundo plano): lo que no ha empezado se descarta y la carta nueva entra ya.
 */
const DESFASE_MAX_S = 2.5;

/** Calla lo que esté diciendo el gritón (al apagar la voz o silenciar todo). */
export function callar() {
  turno += 1;
  fin = 0;
  for (const { fuente } of sonando) {
    try { fuente.stop(); } catch { /* ya había terminado */ }
  }
  sonando = [];
}

/** Descarta lo agendado que no ha empezado; lo que ya suena termina su línea. */
function descartarPendiente(/** @type {number} */ ahora) {
  fin = 0;
  sonando = sonando.filter(({ fuente, inicio }) => {
    if (inicio <= ahora) {
      fin = Math.max(fin, inicio + (fuente.buffer?.duration ?? 0));
      return true;
    }
    try { fuente.stop(); } catch { /* ya había terminado */ }
    return false;
  });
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
  // En segundo plano no se agenda nada: al volver sonaría todo junto y desfasado.
  if (!lista.length || !debeHablar(preferencias()) || document.hidden) return cadena;
  const bus = busDeVoz();
  if (!bus) return cadena;
  const ctx = bus.context;
  const mio = turno;
  const miCarta = op.carta ? ++cartas : cartas;
  // Se baja y decodifica de inmediato; solo el agendado espera su turno.
  const preparar = (async () => {
    const f = await elegirFormato(ctx);
    if (!f) return [];
    precargar(f);
    return Promise.all(lista.map((id) => buffer(ctx, f, id)));
  })();
  const agendar = async () => {
    const listos = await preparar;
    if (mio !== turno || !debeHablar(preferencias()) || document.hidden || ctx.state !== 'running') return;
    // Si mientras se bajaba ya salió otra carta, esta se quedó atrás: se canta solo la última.
    if (op.carta && miCarta !== cartas) return;
    const ahora = ctx.currentTime;
    if (!op.carta && fin - ahora > ESPERA_MAX_S) return;
    if (op.carta && fin - ahora > DESFASE_MAX_S) descartarPendiente(ahora);
    let t = Math.max(ahora + (op.entrada ?? 0.05), fin + PAUSA_S);
    for (const b of listos) {
      if (!b) continue;
      const fuente = ctx.createBufferSource();
      fuente.buffer = b;
      fuente.connect(bus);
      fuente.onended = () => { sonando = sonando.filter((x) => x.fuente !== fuente); };
      fuente.start(t);
      sonando.push({ fuente, inicio: t });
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

// Al salir de la app el reloj del audio se detiene o se atrasa, y las cartas que lleguen mientras
// se agendarían una tras otra: al volver, el gritón iría cartas atrás de la pantalla.
// Se calla al salir; al volver canta la carta de ese momento (app.js).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) callar();
});
