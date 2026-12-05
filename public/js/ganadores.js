// La pantalla final: la lista de los primeros ganadores y el mapa de cuántos hubo por estado.
// Funciones puras que regresan HTML, para poder probarlas sin navegador.

import { SIN_APODO } from './protocolo.js';
import { apodoDeCodigo } from './apodos.js';
import { ESTADOS } from './estados.js';

const escapar = (texto) => String(texto).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Lista de ganadores. `yo` es el lugar del jugador en esta ronda (0 si no ganó). */
export function htmlListaGanadores(datos, yo) {
  if (!datos || datos.total === 0) return '<p class="ganadores-nadie">Nadie llenó su carta en esta ronda.</p>';
  const filas = datos.lista.map(({ lugar, apodo, estado }) => {
    const nombre = apodo === SIN_APODO ? 'Jugador' : (apodoDeCodigo(apodo) ?? 'Jugador');
    const tuyo = lugar === yo;
    // El estado es el que Cloudflare deduce de la conexión; si no se sabe, no se escribe nada.
    const deDonde = ESTADOS[(estado ?? 0) - 1]?.nombre;
    return `<li${tuyo ? ' class="tuyo"' : ''}><span class="ganador-lugar">${lugar}</span><span class="ganador-apodo">${escapar(nombre)}${tuyo ? ' <span class="ganador-tu">(tú)</span>' : ''}${deDonde ? `<span class="ganador-estado"> · ${escapar(deDonde)}</span>` : ''}</span></li>`;
  }).join('');
  const resto = datos.total - datos.lista.length;
  const mas = resto > 0 ? `<p class="ganadores-mas">y ${resto.toLocaleString('es-MX')} ${resto === 1 ? 'ganador' : 'ganadores'} más</p>` : '';
  return `<ol class="ganadores-lista">${filas}</ol>${mas}`;
}

/** Nivel de color de un cuadro: 0 sin ganadores, 1 algunos, 2 los estados con más. */
function nivel(n, maximo) {
  if (n === 0) return 0;
  return n * 2 > maximo ? 2 : 1;
}

/**
 * Mapa de cuadros de los 32 estados con cuántos ganadores hubo en cada uno, más una línea de
 * texto con los mismos datos, que es lo que lee el lector de pantalla.
 */
export function htmlMapaGanadores(porEstado) {
  if (!porEstado || porEstado.length < ESTADOS.length + 1) return '';
  const enMexico = ESTADOS.reduce((suma, _, i) => suma + porEstado[i + 1], 0);
  const fuera = porEstado[0];
  if (enMexico + fuera === 0) return '';
  const maximo = Math.max(1, ...porEstado.slice(1));
  const lado = 26;
  const paso = 29;
  const cuadros = ESTADOS.map((e, i) => {
    const n = porEstado[i + 1];
    const x = e.c * paso;
    const y = e.f * paso;
    const texto = n > 0
      ? `<text x="${x + lado / 2}" y="${y + 11}" class="mapa-codigo">${e.codigo}</text><text x="${x + lado / 2}" y="${y + 22}" class="mapa-cuenta">${n > 999 ? '999+' : n}</text>`
      : `<text x="${x + lado / 2}" y="${y + 16}" class="mapa-codigo">${e.codigo}</text>`;
    return `<g class="mapa-nivel-${nivel(n, maximo)}"><rect x="${x}" y="${y}" width="${lado}" height="${lado}" rx="4"/>${texto}</g>`;
  }).join('');
  const con = ESTADOS.map((e, i) => [e.nombre, porEstado[i + 1]]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const resumen = [
    ...con.map(([nombre, n]) => `${nombre} ${n}`),
    ...(fuera > 0 ? [`fuera de México o sin dato ${fuera}`] : []),
  ].join(', ');
  return `<figure class="mapa-ganadores">
  <figcaption>De dónde son los ganadores</figcaption>
  <svg viewBox="-2 -2 ${9 * paso + lado + 4} ${5 * paso + lado + 4}" aria-hidden="true" focusable="false">${cuadros}</svg>
  <p class="mapa-resumen"><span class="solo-lector">Ganadores por estado: </span>${fuera > 0 ? `${fuera.toLocaleString('es-MX')} fuera de México o sin dato.` : ''}<span class="solo-lector"> ${escapar(resumen)}.</span></p>
</figure>`;
}
