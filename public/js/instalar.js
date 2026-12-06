// Aviso para poner la Lotería en la pantalla de inicio del teléfono. Vive en la hoja
// de fin de ronda, un momento tranquilo entre rondas. Android ofrece instalarla solo,
// así que ahí el aviso es un botón; el iPhone nunca lo ofrece, así que el aviso dice
// dónde tocar. No aparece si ya está instalada, si se cerró o en computadora.

import { CLAVE_INSTALAR, mostrarAvisoInstalar, plataformaInstalacion } from './instalar-logica.js';

/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const aviso = $('instalar');
const texto = $('instalar-texto');
const agregar = $('instalar-agregar');
const cerrar = $('instalar-cerrar');

const plataforma = plataformaInstalacion({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: matchMedia('(display-mode: standalone)').matches
    || /** @type {any} */ (navigator).standalone === true,
});

/** El evento beforeinstallprompt que espera a que alguien toque el botón. Sirve una sola vez. */
/** @type {any} */
let oferta = null;
let cerrado = (() => {
  try { return localStorage.getItem(CLAVE_INSTALAR) === '1'; } catch { return false; }
})();

function pintar() {
  aviso.hidden = !mostrarAvisoInstalar({ plataforma, cerrado, hayOferta: !!oferta });
  agregar.hidden = plataforma !== 'android';
  cerrar.textContent = plataforma === 'ios' ? 'Entendido' : 'Ahora no';
}

function cerrarParaSiempre() {
  cerrado = true;
  try { localStorage.setItem(CLAVE_INSTALAR, '1'); } catch { /* sin almacenamiento: solo por esta visita */ }
  pintar();
}

if (plataforma === 'ios') {
  texto.innerHTML = 'En Safari, toca <strong>Compartir</strong> (el cuadro con una flecha hacia arriba, '
    + 'a veces dentro del menú ⋯) y elige <strong>Agregar a inicio</strong>. Se abrirá como cualquier app.';
} else {
  texto.textContent = 'Agrégala a tu pantalla de inicio y ábrela como cualquier app.';
}

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // se ofrece desde el aviso, no con la barra del navegador
  oferta = e;
  pintar();
});
addEventListener('appinstalled', () => cerrarParaSiempre());

agregar.addEventListener('click', async () => {
  const e = oferta;
  if (!e) return;
  oferta = null;
  e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') cerrarParaSiempre();
  else pintar();
});
cerrar.addEventListener('click', cerrarParaSiempre);

pintar();
