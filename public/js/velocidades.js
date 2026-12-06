// Opciones del juego sin internet. Aparte de sala-local.js para que el menú las conozca
// sin cargar la sala.

/** Contra cuántos jugadores simulados se juega sin internet. */
export const NUMERO_BOTS = 10;

/**
 * La dificultad sin internet: qué tan seguido se canta y qué tan rápido reaccionan los
 * simulados (ritmo multiplica sus tiempos). "tranquila" es el paso de la sala en línea.
 */
export const VELOCIDADES = {
  tranquila: { nombre: 'Tranquila', cartaMs: 6000, graciaMs: 10000, ritmo: 1 },
  normal: { nombre: 'Normal', cartaMs: 4000, graciaMs: 7000, ritmo: 0.7 },
  rapida: { nombre: 'Rápida', cartaMs: 2000, graciaMs: 5000, ritmo: 0.4 },
};

/** @param {unknown} nombre @returns {keyof typeof VELOCIDADES} */
export const velocidadValida = (nombre) => (typeof nombre === 'string' && Object.hasOwn(VELOCIDADES, nombre) ? /** @type {any} */ (nombre) : 'tranquila');
