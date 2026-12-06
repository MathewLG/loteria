// Cómo agrega este navegador la Lotería a la pantalla de inicio (lo usa instalar.js).
//   instalada  ya se abrió desde la pantalla de inicio: no hay nada que sugerir
//   ios        iPhone o iPad: solo a mano, desde el menú Compartir de Safari
//   android    Android: el navegador lo ofrece solo (beforeinstallprompt)
//   otra       computadora, o un teléfono que no reconocemos: sin aviso
// iPadOS se presenta como Mac, así que una Mac con pantalla táctil cuenta como iOS.

/**
 * @param {{ userAgent?: string, platform?: string, maxTouchPoints?: number, standalone?: boolean }} [n]
 * @returns {'instalada' | 'ios' | 'android' | 'otra'}
 */
export function plataformaInstalacion({ userAgent = '', platform = '', maxTouchPoints = 0, standalone = false } = {}) {
  if (standalone) return 'instalada';
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  if (platform === 'MacIntel' && maxTouchPoints > 1) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return 'otra';
}

/** Una vez cerrado, el aviso no vuelve en este dispositivo. */
export const CLAVE_INSTALAR = 'loteria:aviso-instalar-cerrado';

/**
 * Si el aviso se muestra. En Android solo cuando el navegador ya ofreció instalar
 * (si no, el botón no haría nada).
 * @param {{ plataforma: string, cerrado: boolean, hayOferta: boolean }} e
 */
export function mostrarAvisoInstalar({ plataforma, cerrado, hayOferta }) {
  if (cerrado) return false;
  return plataforma === 'ios' || (plataforma === 'android' && hayOferta);
}
