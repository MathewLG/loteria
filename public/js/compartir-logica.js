// Lo que dice la imagen y el mensaje para presumir un lugar (HU-19). Sin DOM, para probarlo.

const ORDINALES = ['', 'primer', 'segundo', 'tercer', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno', 'décimo'];

/** "primer lugar", "lugar 14": como se dice en voz alta. */
export function textoLugar(lugar) {
  return lugar >= 1 && lugar < ORDINALES.length ? `${ORDINALES[lugar]} lugar` : `lugar ${lugar}`;
}

/** El mensaje que acompaña a la imagen al compartirla. */
export function mensajeCompartir({ lugar, ronda, url }) {
  return `Llené mi carta en ${textoLugar(lugar)} de la ronda ${ronda} de la Lotería. ¿Me ganas? ${url}`;
}

/** Nombre del archivo de la imagen. */
export const archivoCompartir = (ronda, lugar) => `loteria-ronda-${ronda}-lugar-${lugar}.png`;
