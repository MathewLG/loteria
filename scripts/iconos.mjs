// Dibuja los íconos de la pantalla de inicio con el arte de El Corazón, para que
// el ícono sea una carta más de la baraja.
//   node scripts/iconos.mjs
// Escribe public/iconos/*.png (los del manifiesto y el de iPhone). Hay que correrlo
// otra vez si cambia el dibujo de la carta; los PNG van en el repositorio.
// sharp ya viene con wrangler (miniflare lo usa), así que no es una dependencia aparte.
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { ARTE } from '../public/js/cartas.js';
import { TINTA, TINTAS } from '../public/js/grabado.js';

const CORAZON = 27;
// Cuadro de la carta (en sus coordenadas de 200×300) centrado en el corazón.
const ENCUADRE = '12 53 180 180';

// marco: papel con borde de tinta, como el canto de una carta. redondo: esquinas
// redondeadas para los íconos "any", que el sistema muestra tal cual.
// Sin marco: el ícono "maskable", que Android recorta a su forma; el dibujo queda
// dentro del círculo central (radio 205 de 512) que Android siempre respeta.
export function dibujo({ marco, redondo }) {
  const r = redondo ? 112 : 0;
  const fondo = marco
    ? `<rect width="512" height="512" rx="${r}" fill="${TINTA}"/>
  <rect x="26" y="26" width="460" height="460" rx="${Math.max(r - 26, 0)}" fill="${TINTAS.papel}"/>`
    : `<rect width="512" height="512" fill="${TINTAS.papel}"/>`;
  const lado = marco ? 410 : 390;
  const o = (512 - lado) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  ${fondo}
  <svg x="${o}" y="${o}" width="${lado}" height="${lado}" viewBox="${ENCUADRE}">${ARTE[CORAZON]}</svg>
</svg>`;
}

export const ICONOS = [
  { archivo: 'public/iconos/icono-192.png', lado: 192, marco: true, redondo: true },
  { archivo: 'public/iconos/icono-512.png', lado: 512, marco: true, redondo: true },
  { archivo: 'public/iconos/maskable-512.png', lado: 512, marco: false, redondo: false },
  // iPhone y iPad redondean las esquinas por su cuenta.
  { archivo: 'public/iconos/apple-touch-icon.png', lado: 180, marco: true, redondo: false },
];

if (import.meta.url === `file://${process.argv[1]}`) {
  await mkdir('public/iconos', { recursive: true });
  for (const icono of ICONOS) {
    const png = await sharp(Buffer.from(dibujo(icono))).resize(icono.lado, icono.lado).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(icono.archivo, png);
    console.log(`escrito ${icono.archivo}`);
  }
}
