// Un jugador simulado: marca las cartas que le salen con su propio ritmo y grita
// ¡Lotería! cuando llena su carta. Lo usan scripts/bots.mjs (contra una sala de verdad)
// y la sala local del modo sin internet (sala-local.js).

import { FASE, T, codificarElijo, codificarLoteria, cumpleFigura, mascaraCantadas } from './protocolo.js';
import { aHex } from './baraja.js';

/**
 * @param {{
 *   enviar: (datos: Uint8Array) => void,
 *   programar?: (fn: () => void, ms: number) => void,
 *   aleatorio?: () => number,
 *   alGanar?: (lugar: number) => void,
 *   ritmo?: number,
 * }} o  ritmo: multiplica sus tiempos de reacción (menos de 1, más rápido). 1 es el ritmo de la sala.
 */
export function crearBot({ enviar, programar = setTimeout, aleatorio = Math.random, alGanar, ritmo = 1 }) {
  const azar = (min, max) => min + aleatorio() * (max - min);
  // Cada bot tiene su ritmo: unos marcan rápido, otros se distraen.
  const reflejos = azar(300, 2200) * ritmo;
  const distraido = aleatorio() < 0.15;
  let b = { ronda: 0, fase: FASE.ESPERA, figura: 0, tablas: [], tabla: [], cantadas: [], marcadas: 0, gritando: false, gano: false, espectador: false };
  // Conserva su carta entre rondas, como un jugador real; con el pase vuelve a su ronda si se reconecta.
  let carta = Math.floor(aleatorio() * 1000);
  let base = carta;
  /** @type {{ ronda: number, carta: number, hex: string } | null} */
  let pase = null;

  const revisar = () => {
    if (b.gano || b.gritando || b.espectador || b.fase !== FASE.CANTANDO) return;
    if (!cumpleFigura(b.marcadas, b.figura)) return;
    b.gritando = true;
    const ronda = b.ronda;
    programar(() => enviar(codificarLoteria(ronda, b.marcadas)), azar(200, 1500) * ritmo);
  };

  /** @param {any} m mensaje ya decodificado */
  function recibir(m) {
    if (m.tipo === T.ESTADO) {
      base = m.base ?? 0;
      if (m.tablas.length) carta = m.numeroCarta ?? 0;
      if (m.pase) pase = { ronda: m.ronda, carta, hex: aHex(m.pase) };
      b = {
        ronda: m.ronda, fase: m.fase, figura: m.figura, tablas: m.tablas, tabla: m.tabla, cantadas: [...m.cantadas],
        marcadas: mascaraCantadas(m.tabla, m.cantadas), gritando: false, gano: m.lugar > 0, espectador: m.espectador,
      };
      // En la espera casi todos conservan su carta; uno de cada cinco la cambia.
      if (m.fase === FASE.ESPERA && m.tablas.length === 3 && aleatorio() < 0.2) {
        const indice = 1 + Math.floor(aleatorio() * 2);
        const ronda = b.ronda;
        programar(() => enviar(codificarElijo(ronda, indice)), azar(100, 1000));
      }
    } else if (m.tipo === T.ELECCION && m.ok) {
      carta = (base + m.indice) % 1000;
      if (m.pase) pase = { ronda: b.ronda, carta, hex: aHex(m.pase) };
      b.tabla = b.tablas[m.indice] ?? b.tabla;
      b.marcadas = mascaraCantadas(b.tabla, b.cantadas);
    } else if (m.tipo === T.CARTA && m.ronda === b.ronda) {
      b.fase = FASE.CANTANDO;
      b.cantadas.push(m.carta);
      const pos = b.tabla.indexOf(m.carta);
      if (pos >= 0 && !(distraido && aleatorio() < 0.4)) {
        const ronda = b.ronda;
        programar(() => { if (b.ronda === ronda) { b.marcadas |= 1 << pos; revisar(); } }, reflejos);
      }
    } else if (m.tipo === T.RESULTADO) {
      b.gritando = false;
      if (m.ok && !b.gano) {
        b.gano = true;
        alGanar?.(m.lugar);
      }
    }
  }

  /** Lo que el bot manda en la URL al conectar: su carta y, si lo tiene, el pase de la ronda. */
  function vuelta() {
    return `&c=${carta}` + (pase && pase.carta === carta ? `&r=${pase.ronda}&p=${pase.hex}` : '');
  }

  return { recibir, vuelta };
}
