// La pantalla final: la lista de los primeros ganadores y el mapa de cuántos hubo por estado.
// Funciones puras que regresan HTML, para poder probarlas sin navegador.

import { SIN_APODO } from './protocolo.js';
import { apodoDeCodigo } from './apodos.js';
import { ESTADOS } from './estados.js';
import { ETIQUETAS, MAPA_ALTO, MAPA_ANCHO, TRAZOS } from './mapa-mexico.js';

const escapar = (texto) => String(texto).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * Lista de ganadores. `yo` es el lugar del jugador en esta ronda (0 si no llenó su carta).
 * `datos.total` cuenta a todos los que llenaron; ganan los primeros `cupo` lugares (el 10%).
 */
export function htmlListaGanadores(datos, yo, cupo = Infinity) {
  if (!datos || datos.total === 0) return '<p class="ganadores-nadie">Nadie llenó su carta en esta ronda.</p>';
  const ganan = Math.min(datos.total, Math.max(1, cupo || 0));
  const lista = datos.lista.filter(({ lugar }) => lugar <= ganan);
  const filas = lista.map(({ lugar, apodo, estado }) => {
    const nombre = apodo === SIN_APODO ? 'Jugador' : (apodoDeCodigo(apodo) ?? 'Jugador');
    const tuyo = lugar === yo;
    // El estado es el que Cloudflare deduce de la conexión; si no se sabe, no se escribe nada.
    const deDonde = ESTADOS[(estado ?? 0) - 1]?.nombre;
    return `<li${tuyo ? ' class="tuyo"' : ''}><span class="ganador-lugar">${lugar}</span><span class="ganador-apodo">${escapar(nombre)}${tuyo ? ' <span class="ganador-tu">(tú)</span>' : ''}${deDonde ? `<span class="ganador-estado"> · ${escapar(deDonde)}</span>` : ''}</span></li>`;
  }).join('');
  const resto = ganan - lista.length;
  const mas = resto > 0 ? `<p class="ganadores-mas">y ${resto.toLocaleString('es-MX')} ${resto === 1 ? 'ganador' : 'ganadores'} más</p>` : '';
  const despues = datos.total - ganan;
  const llenaron = despues > 0
    ? `<p class="ganadores-mas">${despues.toLocaleString('es-MX')} ${despues === 1 ? 'jugador llenó su carta' : 'jugadores llenaron su carta'} después.</p>`
    : '';
  return `<ol class="ganadores-lista">${filas}</ol>${mas}${llenaron}`;
}

/** Color de un estado: crema sin ganadores, cempasúchil con algunos, grana los que tienen más. */
function color(n, maximo) {
  if (n === 0) return '#FBF5E6';
  return n * 2 > maximo ? '#B8322A' : '#E3A21A';
}

const TINTA = '#1B1714';
const FRIJOL = 'M5 14 C3 6 11 1 19 3 C25 4 27 8 31 6 C36 4 39 10 37 16 C34 23 24 25 16 23 C9 22 6 19 5 14 Z';
// Olas del Pacífico y del Golfo, como en el agua de las cartas.
const OLAS = [[24, 250], [70, 300], [150, 340], [270, 372], [20, 150], [448, 118], [500, 170]];

/**
 * Acomoda los frijoles con el número de ganadores. Empiezan en el centro de su estado; si chocan
 * con uno ya puesto (la Ciudad de México y el Estado de México, por ejemplo), se mueven alrededor
 * y una línea los une con su estado.
 */
function acomodarFrijoles(conGanadores) {
  const puestos = [];
  const choca = (x, y) => puestos.some((p) => Math.abs(x - p.x) < 40 && Math.abs(y - p.y) < 28);
  for (const { codigo, n } of conGanadores) {
    const [ox, oy] = ETIQUETAS[codigo];
    let x = ox;
    let y = oy;
    if (choca(x, y)) {
      busqueda: for (const radio of [36, 50, 64, 78]) {
        for (let k = 0; k < 12; k++) {
          const angulo = ((k * 30 + 90) * Math.PI) / 180;
          const px = ox + Math.cos(angulo) * radio;
          const py = oy + Math.sin(angulo) * radio * 0.8;
          if (!choca(px, py)) { x = px; y = py; break busqueda; }
        }
      }
    }
    puestos.push({ codigo, n, ox, oy, x, y });
  }
  return puestos;
}

const r = (v) => Math.round(v * 10) / 10;

/**
 * El mapa de ganadores como una carta más de la lotería: marco negro, papel crema, el país con
 * sus 32 estados entintados con el color corrido de las cartas, y un frijol con el número de
 * ganadores sobre cada estado que tuvo. Debajo, una línea de texto con los mismos datos, que es
 * lo que lee el lector de pantalla.
 */
export function htmlMapaGanadores(porEstado) {
  if (!porEstado || porEstado.length < ESTADOS.length + 1) return '';
  const enMexico = ESTADOS.reduce((suma, _, i) => suma + porEstado[i + 1], 0);
  const fuera = porEstado[0];
  if (enMexico + fuera === 0) return '';
  const maximo = Math.max(1, ...porEstado.slice(1));
  const cuenta = (codigo) => porEstado[ESTADOS.findIndex((e) => e.codigo === codigo) + 1];
  const margen = 20;
  const banda = 46;
  const ancho = MAPA_ANCHO + 2 * margen + 24;
  const alto = MAPA_ALTO + 2 * margen + banda + 24;
  const rellenos = Object.entries(TRAZOS).map(([codigo, d]) => `<path d="${d}" fill="${color(cuenta(codigo), maximo)}"/>`).join('');
  const contornos = Object.values(TRAZOS).map((d) => `<path d="${d}"/>`).join('');
  const conGanadores = ESTADOS.map((e, i) => ({ codigo: e.codigo, n: porEstado[i + 1] })).filter((e) => e.n > 0).sort((a, b) => b.n - a.n);
  const frijoles = acomodarFrijoles(conGanadores).map(({ n, ox, oy, x, y }) => {
    const linea = x !== ox || y !== oy
      ? `<path d="M${r(ox)} ${r(oy)} L${r(x)} ${r(y)}" stroke="${TINTA}" stroke-width="1.6"/><circle cx="${r(ox)}" cy="${r(oy)}" r="2.6" fill="${TINTA}"/>`
      : '';
    return `${linea}<g transform="translate(${r(x)} ${r(y)})"><path d="${FRIJOL}" transform="translate(-21 -13) scale(1.05)" fill="#C99A6B" stroke="${TINTA}" stroke-width="2"/><text y="5.5" class="mapa-cuenta">${n > 999 ? '999+' : n}</text></g>`;
  }).join('');
  const olas = OLAS.map(([x, y]) => `<path d="M${x + 12} ${y + 12} c6 -5 12 -5 18 0 s12 5 18 0"/>`).join('');
  const con = conGanadores.map(({ codigo, n }) => `${ESTADOS.find((e) => e.codigo === codigo).nombre} ${n}`);
  const resumen = [...con, ...(fuera > 0 ? [`fuera de México o sin dato ${fuera}`] : [])].join(', ');
  const pie = alto - 12 - banda;
  return `<figure class="mapa-ganadores">
  <figcaption class="solo-lector">De dónde son los ganadores</figcaption>
  <svg viewBox="0 0 ${ancho} ${alto}" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="${ancho - 2}" height="${alto - 2}" rx="14" fill="${TINTA}"/>
    <rect x="8" y="8" width="${ancho - 16}" height="${alto - 16}" rx="7" fill="#F3E7CB"/>
    <g fill="none" stroke="#2F4F8F" stroke-width="2.4" stroke-linecap="round">${olas}</g>
    <g transform="translate(${12 + margen} ${12 + margen})">
      <g transform="translate(2.5 2)">${rellenos}</g>
      <g fill="none" stroke="${TINTA}" stroke-width="1.6" stroke-linejoin="round">${contornos}</g>
      ${frijoles}
    </g>
    <rect x="14" y="14" width="${ancho - 28}" height="${alto - 28}" fill="none" stroke="${TINTA}" stroke-width="2"/>
    <path d="M14 14 L58 14 L14 58 Z" fill="${TINTA}"/>
    <path d="M14 ${pie} L${ancho - 14} ${pie}" stroke="${TINTA}" stroke-width="3"/>
    <text x="${ancho / 2}" y="${alto - 26}" class="mapa-titulo">DE DÓNDE GANARON</text>
  </svg>
  <p class="mapa-resumen"><span class="solo-lector">Ganadores por estado: </span>${fuera > 0 ? `${fuera.toLocaleString('es-MX')} fuera de México o sin dato.` : ''}<span class="solo-lector"> ${escapar(resumen)}.</span></p>
</figure>`;
}
