// Reglas de presentación sin DOM, para poder probarlas.
import { FASE } from './protocolo.js';

/**
 * Si el jugador ganó: llenó su carta y su lugar entra en el cupo de la ronda (el 10% de los
 * jugadores, ver cupoDeGanadores). Mientras no llega el cupo, solo cuenta el primer lugar.
 */
export function gano(s) {
  return s.lugar > 0 && s.lugar <= Math.max(1, s.cupo || 0);
}

/** Cuántos ganan, dicho para el jugador. */
export function textoCupo(cupo) {
  const n = Math.max(1, cupo || 0);
  return n === 1 ? 'Gana el primer lugar.' : `Ganan los primeros ${n.toLocaleString('es-MX')} lugares.`;
}

/** El resultado de la ronda para la hoja de fin. `ganadores` cuenta a todos los que llenaron. */
export function textoResultado(s) {
  if (gano(s)) return `¡Ganaste! Llegaste en el lugar ${s.lugar}. ${textoCupo(s.cupo)}`;
  if (s.lugar) return `Llenaste tu carta en el lugar ${s.lugar}. ${textoCupo(s.cupo)}`;
  if (s.ganadores === 0) return 'Nadie llenó su carta esta vez.';
  const ganaron = Math.min(s.ganadores, Math.max(1, s.cupo || 0));
  return `Ganaron ${ganaron.toLocaleString('es-MX')} ${ganaron === 1 ? 'persona' : 'personas'}.${s.espectador ? '' : ' Esta vez no te tocó.'}`;
}

/** Texto y estado del botón principal: siempre dice por qué no se puede gritar. */
export function textoBoton(s) {
  if (!s.conectado) return { texto: s.ronda ? 'Sin conexión' : 'Conectando…', deshabilitado: true };
  if (s.espectador) return { texto: 'Juegas en la siguiente ronda', deshabilitado: true };
  if (s.lugar) return { texto: `${gano(s) ? 'Ganaste' : 'Llenaste'}: lugar ${s.lugar}`, deshabilitado: true };
  if (s.descalificado) return { texto: 'Fuera de esta ronda', deshabilitado: true };
  if (s.esperandoResultado) return { texto: 'Revisando tu carta…', deshabilitado: true };
  if (s.fase === FASE.ESPERA) return { texto: 'Espera la primera carta', deshabilitado: true };
  if (s.fase === FASE.TERMINADA) return { texto: 'Ronda terminada', deshabilitado: true };
  return { texto: '¡Lotería!', deshabilitado: false };
}

/** Estimación del tiempo hasta la siguiente ronda para quien mira como espectador. */
export function msHastaSiguienteRonda({ catalogo, cantadas, msEntreCartas, msParaSiguienteCarta }) {
  const restantes = Math.max(0, catalogo - cantadas);
  if (restantes === 0) return Math.max(0, msParaSiguienteCarta);
  return Math.max(0, msParaSiguienteCarta + (restantes - 1) * msEntreCartas + msEntreCartas);
}

/** "3 min", "45 s": suficiente para una estimación, sin falsa precisión. */
export function duracionAproximada(ms) {
  const seg = Math.ceil(ms / 1000);
  if (seg < 60) return `${seg} s`;
  return `${Math.round(seg / 60)} min`;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Etiqueta de una ronda reciente para el selector de verificar.html:
 * "Ronda 12 · 21 nov · 3 ganadores". Toma la fecha de la clave (AAAA-MM-DD/…) si no viene aparte.
 */
/**
 * @param {{ clave?: string, ronda: number, fecha?: string | null, ganadores: number }} reciente
 */
export function textoRondaReciente({ clave = '', ronda, fecha = null, ganadores }) {
  const iso = String(fecha ?? clave).slice(0, 10);
  const [, mes, dia] = iso.split('-').map(Number);
  const partes = [`Ronda ${ronda}`];
  if (mes >= 1 && mes <= 12 && dia >= 1) partes.push(`${dia} ${MESES[mes - 1]}`);
  const n = Number(ganadores);
  if (Number.isFinite(n)) partes.push(n === 0 ? 'sin ganadores' : `${n} ${n === 1 ? 'ganador' : 'ganadores'}`);
  return partes.join(' · ');
}
