// Pantalla de bienvenida: el toque que hace falta para que el juego suene.
//
// Ningún navegador deja sonar una página antes de que la persona la toque (política de
// autoplay). En vez de esperar un toque cualquiera, la bienvenida lo vuelve parte de entrar
// al juego: el botón despierta el audio y el gritón canta enseguida lo que está pasando.
// Si el navegador ya deja sonar sin gesto, o el jugador tiene todo silenciado, no aparece.

import { svgCarta } from './cartas.js';
import { alDespertar, despertar, hayQueSonar } from './audio.js';

/** Las tres cartas del abanico: la primera de la baraja al centro. */
const ABANICO = [2, 1, 54];

/**
 * Muestra la bienvenida si hace falta. alEntrar se llama una sola vez, cuando el jugador
 * entra (o de inmediato si la bienvenida no hace falta).
 * @param {() => void} alEntrar
 */
export function bienvenida(alEntrar) {
  const dialogo = /** @type {HTMLDialogElement | null} */ (document.getElementById('bienvenida'));
  let entro = false;
  const entrar = () => {
    if (entro) return;
    entro = true;
    if (dialogo?.open) dialogo.close();
    alEntrar();
  };
  if (!dialogo || typeof dialogo.showModal !== 'function' || !hayQueSonar()) {
    entrar();
    return;
  }
  // Si el navegador ya deja sonar sin gesto, la bienvenida no aparece; si lo deja después
  // (otro gesto en la página), se quita sola.
  alDespertar(entrar);
  if (entro) return;
  const cartas = /** @type {HTMLElement} */ (dialogo.querySelector('.bienvenida-cartas'));
  cartas.innerHTML = ABANICO.map((n) => `<div class="bienvenida-carta">${svgCarta(n)}</div>`).join('');
  dialogo.showModal();
  // El botón es un gesto: despierta el audio dentro del mismo toque (Safari lo exige así).
  /** @type {HTMLButtonElement} */ (dialogo.querySelector('#boton-entrar')).addEventListener('click', () => {
    despertar();
    entrar();
  });
  // Escape también entra: el teclado ya despertó el audio con la tecla.
  dialogo.addEventListener('cancel', (e) => {
    e.preventDefault();
    despertar();
    entrar();
  });
}
