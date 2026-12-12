// Lógica pura de la voz del gritón: qué líneas dice en cada momento del juego.
// No toca Web Audio, así se prueba con node:test. La reproducción está en voz.js.

import { LINEAS } from './voz-lineas.js';

/** Pausa entre dos líneas seguidas, en segundos. */
export const PAUSA_S = 0.15;
/** La campanita de carta nueva suena primero; la voz entra después de ella. */
export const ENTRADA_S = 0.3;
/**
 * Holgura después de lo que canta el gritón, antes de la siguiente carta: cubre lo que tarda
 * la carta en llegar por la red y la voz en bajarse y decodificarse en el teléfono.
 */
export const HOLGURA_S = 0.9;
/**
 * Con este ritmo o más lento (el de la sala en línea, 6 s) se canta también la frase.
 * A ritmos más rápidos (normal y rápida sin internet) se canta solo el nombre.
 */
export const RITMO_CON_FRASE_MS = 6000;

const dos = (/** @type {number} */ n) => String(n).padStart(2, '0');

/** Si hay grabación para esta línea. */
export const existe = (/** @type {string} */ id) => Object.hasOwn(LINEAS, id);

/**
 * Duración de una lista de líneas dichas una tras otra.
 * @param {string[]} ids
 */
export function duracion(ids) {
  return ids.reduce((t, id, i) => t + (LINEAS[id]?.s ?? 0) + (i > 0 ? PAUSA_S : 0), 0);
}

/**
 * El nombre de la carta según el momento de la ronda. El guion pide tres lecturas:
 * A en medio de la ronda, B como primera carta (remata «¡Se va y se corre con…!»)
 * y C como última. Si no hay grabación de B o C, se usa A.
 * @param {number} carta
 * @param {'A' | 'B' | 'C'} momento
 */
export function nombreDe(carta, momento) {
  const id = `CAR-${dos(carta)}-${momento}`;
  return existe(id) ? id : `CAR-${dos(carta)}-A`;
}

/**
 * La línea de la frase que se ve en pantalla, o null si la carta no tiene frase grabada.
 * @param {number} carta
 * @param {number} indiceGrito  posición de la frase en GRITOS[carta], o -1
 */
export function fraseDe(carta, indiceGrito) {
  if (indiceGrito < 0) return null;
  const id = `FRA-${dos(carta)}-${indiceGrito + 1}`;
  return existe(id) ? id : null;
}

/**
 * @typedef {{ carta: number, indice: number, catalogo: number, ronda: number, indiceGrito: number, ritmoMs: number }} CartaCantada
 *   indice cuenta desde 1; catalogo es cuántas cartas tiene la ronda; ritmoMs es el tiempo
 *   base entre cartas de la sala (6 s en línea).
 */

/**
 * Lo que canta el gritón cuando sale una carta. Lo calculan igual la sala (para saber cuánto
 * esperar) y el teléfono (para cantarlo), así que nunca se corta: la carta dura lo que haga falta.
 * @param {CartaCantada} c
 * @returns {string[]}
 */
export function lineasDeCarta({ carta, indice, catalogo, ronda, indiceGrito, ritmoMs }) {
  /** @type {string[]} */
  let lineas;
  if (indice === 1) {
    // Las dos fórmulas de arranque se alternan entre rondas.
    lineas = [ronda % 2 === 0 ? 'INI-01' : 'INI-02', nombreDe(carta, 'B')].filter(existe);
  } else if (indice === catalogo) {
    lineas = ['JUE-01', nombreDe(carta, 'C')].filter(existe);
  } else {
    lineas = [nombreDe(carta, 'A')];
  }
  const frase = fraseDe(carta, indiceGrito);
  if (frase && ritmoMs >= RITMO_CON_FRASE_MS) lineas.push(frase);
  return lineas;
}

/**
 * Cuánto debe durar una carta antes de que salga la siguiente: el ritmo de la sala, o más si
 * lo que canta el gritón no cabe. Así el audio nunca se corta.
 * @param {CartaCantada} c
 */
export function msDeCarta(c) {
  const necesario = Math.ceil((ENTRADA_S + duracion(lineasDeCarta(c)) + HOLGURA_S) * 1000);
  return Math.max(c.ritmoMs, necesario);
}

/**
 * Lo que dice al terminar la ronda, según cómo le fue a este jugador.
 * @param {{ gano: boolean, ganadores: number, espectador: boolean }} r
 *   gano: entró en el cupo de ganadores (ver gano en estado-ui.js)
 */
export function lineasDeFin({ gano, ganadores, espectador }) {
  // «¡Ganaste!» solo para quien entra en el cupo; quien llenó después oye «Esta vez no te tocó».
  if (gano) return ['JUE-04', 'JUE-05'];
  if (ganadores === 0) return ['JUE-04', 'JUE-06'];
  return espectador ? ['JUE-04'] : ['JUE-04', 'JUE-07'];
}

/**
 * El grito cuando alguien llena su carta. «¡Buenas!» es la variante tradicional; se alternan por ronda.
 * @param {number} ronda
 */
export function gritoDeLoteria(ronda) {
  return ronda % 2 === 0 ? 'GRI-01' : 'GRI-02';
}

/** Al abrir la espera entre rondas. */
export const LINEAS_ESPERA = ['INI-03', 'INI-05'];

/**
 * Al responder la sala a la elección de carta.
 * @param {number} indice  0 es la carta de siempre
 */
export function lineaDeEleccion(indice) {
  return indice === 0 ? 'INI-07' : 'INI-08';
}

/**
 * Si la voz debe sonar con estas preferencias.
 * @param {import('./audio-logica.js').PreferenciasAudio} p
 */
export function debeHablar(p) {
  return p.voz && !p.silencio && p.volumen > 0;
}

/**
 * Dirección del archivo de una línea.
 * @param {string} id
 * @param {'opus' | 'mp3'} formato
 */
export function archivoDe(id, formato) {
  return `/voz/${id}.${formato}`;
}
