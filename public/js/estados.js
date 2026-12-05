// Los 32 estados de México para el mapa de ganadores. El número de cada estado es su posición
// en la lista más uno; el 0 es "fuera de México o sin dato". Lo usan la sala (para contar) y
// el navegador (para pintar).
//
// El mapa es un cartograma de cuadros: cada estado es un cuadro del mismo tamaño, acomodado
// más o menos donde queda. Así se lee en un teléfono, donde Tlaxcala o la Ciudad de México
// serían invisibles en un mapa real.

/** codigo: ISO 3166-2:MX sin el "MX-". c, f: columna y fila del cuadro. */
export const ESTADOS = [
  { codigo: 'AGU', nombre: 'Aguascalientes', c: 3, f: 2 },
  { codigo: 'BCN', nombre: 'Baja California', c: 0, f: 0 },
  { codigo: 'BCS', nombre: 'Baja California Sur', c: 0, f: 1 },
  { codigo: 'CAM', nombre: 'Campeche', c: 8, f: 4 },
  { codigo: 'CHP', nombre: 'Chiapas', c: 7, f: 5 },
  { codigo: 'CHH', nombre: 'Chihuahua', c: 2, f: 0 },
  { codigo: 'CMX', nombre: 'Ciudad de México', c: 5, f: 3 },
  { codigo: 'COA', nombre: 'Coahuila', c: 3, f: 0 },
  { codigo: 'COL', nombre: 'Colima', c: 2, f: 3 },
  { codigo: 'DUR', nombre: 'Durango', c: 2, f: 1 },
  { codigo: 'GUA', nombre: 'Guanajuato', c: 4, f: 2 },
  { codigo: 'GRO', nombre: 'Guerrero', c: 3, f: 4 },
  { codigo: 'HID', nombre: 'Hidalgo', c: 6, f: 2 },
  { codigo: 'JAL', nombre: 'Jalisco', c: 2, f: 2 },
  { codigo: 'MEX', nombre: 'Estado de México', c: 4, f: 3 },
  { codigo: 'MIC', nombre: 'Michoacán', c: 3, f: 3 },
  { codigo: 'MOR', nombre: 'Morelos', c: 4, f: 4 },
  { codigo: 'NAY', nombre: 'Nayarit', c: 1, f: 2 },
  { codigo: 'NLE', nombre: 'Nuevo León', c: 4, f: 0 },
  { codigo: 'OAX', nombre: 'Oaxaca', c: 6, f: 4 },
  { codigo: 'PUE', nombre: 'Puebla', c: 5, f: 4 },
  { codigo: 'QUE', nombre: 'Querétaro', c: 5, f: 2 },
  { codigo: 'ROO', nombre: 'Quintana Roo', c: 9, f: 4 },
  { codigo: 'SLP', nombre: 'San Luis Potosí', c: 4, f: 1 },
  { codigo: 'SIN', nombre: 'Sinaloa', c: 1, f: 1 },
  { codigo: 'SON', nombre: 'Sonora', c: 1, f: 0 },
  { codigo: 'TAB', nombre: 'Tabasco', c: 7, f: 4 },
  { codigo: 'TAM', nombre: 'Tamaulipas', c: 5, f: 1 },
  { codigo: 'TLA', nombre: 'Tlaxcala', c: 6, f: 3 },
  { codigo: 'VER', nombre: 'Veracruz', c: 7, f: 3 },
  { codigo: 'YUC', nombre: 'Yucatán', c: 9, f: 3 },
  { codigo: 'ZAC', nombre: 'Zacatecas', c: 3, f: 1 },
];

/** Cuántas casillas trae el conteo por estado: los 32 y el 0 de fuera de México. */
export const CASILLAS_DE_ESTADO = ESTADOS.length + 1;

/**
 * Número de estado (1..32) a partir del país y la región que Cloudflare deduce de la conexión.
 * Fuera de México, o sin dato, da 0. Acepta "DIF", el código anterior de la Ciudad de México.
 */
export function estadoDe(pais, region) {
  if (pais !== 'MX' || typeof region !== 'string') return 0;
  const codigo = region.toUpperCase().replace(/^MX-/, '');
  const i = ESTADOS.findIndex((e) => e.codigo === (codigo === 'DIF' ? 'CMX' : codigo));
  return i + 1;
}
