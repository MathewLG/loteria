// Los 32 estados de México para el mapa de ganadores. El número de cada estado es su posición
// en la lista más uno; el 0 es "fuera de México o sin dato". Lo usan la sala (para contar) y
// el navegador (para pintar y para que cada jugador elija el suyo).

/** codigo: ISO 3166-2:MX sin el "MX-". Los contornos están en mapa-mexico.js. */
export const ESTADOS = [
  { codigo: 'AGU', nombre: 'Aguascalientes' },
  { codigo: 'BCN', nombre: 'Baja California' },
  { codigo: 'BCS', nombre: 'Baja California Sur' },
  { codigo: 'CAM', nombre: 'Campeche' },
  { codigo: 'CHP', nombre: 'Chiapas' },
  { codigo: 'CHH', nombre: 'Chihuahua' },
  { codigo: 'CMX', nombre: 'Ciudad de México' },
  { codigo: 'COA', nombre: 'Coahuila' },
  { codigo: 'COL', nombre: 'Colima' },
  { codigo: 'DUR', nombre: 'Durango' },
  { codigo: 'GUA', nombre: 'Guanajuato' },
  { codigo: 'GRO', nombre: 'Guerrero' },
  { codigo: 'HID', nombre: 'Hidalgo' },
  { codigo: 'JAL', nombre: 'Jalisco' },
  { codigo: 'MEX', nombre: 'Estado de México' },
  { codigo: 'MIC', nombre: 'Michoacán' },
  { codigo: 'MOR', nombre: 'Morelos' },
  { codigo: 'NAY', nombre: 'Nayarit' },
  { codigo: 'NLE', nombre: 'Nuevo León' },
  { codigo: 'OAX', nombre: 'Oaxaca' },
  { codigo: 'PUE', nombre: 'Puebla' },
  { codigo: 'QUE', nombre: 'Querétaro' },
  { codigo: 'ROO', nombre: 'Quintana Roo' },
  { codigo: 'SLP', nombre: 'San Luis Potosí' },
  { codigo: 'SIN', nombre: 'Sinaloa' },
  { codigo: 'SON', nombre: 'Sonora' },
  { codigo: 'TAB', nombre: 'Tabasco' },
  { codigo: 'TAM', nombre: 'Tamaulipas' },
  { codigo: 'TLA', nombre: 'Tlaxcala' },
  { codigo: 'VER', nombre: 'Veracruz' },
  { codigo: 'YUC', nombre: 'Yucatán' },
  { codigo: 'ZAC', nombre: 'Zacatecas' },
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
