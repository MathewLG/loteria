// Imagen para presumir el lugar (HU-19). Se dibuja en el teléfono, en un canvas, con la carta
// con la que ganó el jugador; no pasa por ningún servidor. Se comparte con el menú del
// teléfono si lo hay, o se descarga.

import { NOMBRES, svgCarta } from './cartas.js';
import { archivoCompartir, mensajeCompartir, textoLugar } from './compartir-logica.js';
import { TINTA, TINTAS } from './grabado.js';
import { CREDITO_DOBLAJE } from './creditos.js';

const ANCHO = 1080;
// 9:16, el formato de los estados de WhatsApp e historias: cabe la carta entera a buen tamaño.
const ALTO = 1920;
const PAPEL = TINTAS.papel;
const GRANA = TINTAS.grana;
// Estos dos solo existen como variables de CSS (--mantel, --tinta-suave): el canvas no las lee.
const MANTEL = '#E9DCBC';
const TINTA_SUAVE = '#4A3F36';

let fuenteEnSvg = null;

/**
 * Un SVG dibujado como imagen no ve las fuentes de la página: la de los nombres de las cartas
 * va incrustada en cada uno. Se pide una sola vez (sale del caché o del service worker).
 */
async function estiloFuente() {
  if (fuenteEnSvg !== null) return fuenteEnSvg;
  try {
    const datos = new Uint8Array(await (await fetch('/fuentes/alfa-slab-one.woff2')).arrayBuffer());
    let binario = '';
    for (let i = 0; i < datos.length; i += 0x8000) binario += String.fromCharCode(...datos.subarray(i, i + 0x8000));
    fuenteEnSvg = `<style>@font-face{font-family:'Alfa Slab One';src:url(data:font/woff2;base64,${btoa(binario)}) format('woff2');}</style>`;
  } catch {
    fuenteEnSvg = '';
  }
  return fuenteEnSvg;
}

function cargarImagen(svg) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolver(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error('svg')); };
    img.src = url;
  });
}

async function imagenCarta(n, estilo) {
  const svg = svgCarta(n, { compacta: true })
    .replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" `)
    .replace('>', `>${estilo}`);
  return cargarImagen(svg);
}

function redondeado(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Achica la letra hasta que el texto quepa en el ancho dado. */
function ajustar(ctx, texto, familia, tam, ancho, peso = '') {
  let t = tam;
  do { ctx.font = `${peso} ${t}px ${familia}`.trim(); t -= 2; } while (ctx.measureText(texto).width > ancho && t > 20);
}

/**
 * Dibuja la imagen y devuelve un Blob PNG.
 * datos: { lugar, ganadores, ronda, apodo, estado (nombre o ''), tabla (16 números de carta), sitio }
 */
export async function dibujarImagen(datos) {
  await document.fonts?.ready;
  const lienzo = document.createElement('canvas');
  lienzo.width = ANCHO;
  lienzo.height = ALTO;
  const ctx = lienzo.getContext('2d');
  const titulo = "'Alfa Slab One', serif";
  const cuerpo = "'Atkinson Hyperlegible', sans-serif";

  // Papel con marco de grabado: un filete grueso y uno fino, y esquinas de tinta.
  ctx.fillStyle = MANTEL;
  ctx.fillRect(0, 0, ANCHO, ALTO);
  ctx.fillStyle = PAPEL;
  ctx.strokeStyle = TINTA;
  ctx.lineWidth = 10;
  redondeado(ctx, 30, 30, ANCHO - 60, ALTO - 60, 24);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 3;
  redondeado(ctx, 52, 52, ANCHO - 104, ALTO - 104, 14);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  // Registro corrido, como en las cartas: la grana un poco fuera de la tinta.
  ctx.font = `120px ${titulo}`;
  ctx.fillStyle = GRANA;
  ctx.fillText('¡Lotería!', ANCHO / 2 + 6, 200 + 5);
  ctx.fillStyle = TINTA;
  ctx.fillText('¡Lotería!', ANCHO / 2, 200);

  const lugar = textoLugar(datos.lugar);
  const lugarTitulo = lugar[0].toUpperCase() + lugar.slice(1);
  ajustar(ctx, lugarTitulo, titulo, 76, ANCHO - 180);
  ctx.fillText(lugarTitulo, ANCHO / 2, 300);

  ctx.fillStyle = TINTA_SUAVE;
  ctx.font = `40px ${cuerpo}`;
  const de = datos.ganadores > 1 ? ` · ${datos.ganadores} llenaron su carta` : '';
  ctx.fillText(`Ronda ${datos.ronda}${de}`, ANCHO / 2, 360);

  // La carta del jugador: 4 por 4 sobre tinta, como en el juego.
  const estilo = await estiloFuente();
  const lado = 4;
  const hueco = 10;
  const cw = 200;
  const ch = 300;
  const gw = lado * cw + (lado + 1) * hueco;
  const gh = lado * ch + (lado + 1) * hueco;
  const gx = (ANCHO - gw) / 2;
  const gy = 410;
  ctx.fillStyle = TINTA;
  redondeado(ctx, gx, gy, gw, gh, 18);
  ctx.fill();
  const imagenes = await Promise.all(datos.tabla.map((n) => imagenCarta(n, estilo).catch(() => null)));
  imagenes.forEach((img, i) => {
    const x = gx + hueco + (i % lado) * (cw + hueco);
    const y = gy + hueco + Math.floor(i / lado) * (ch + hueco);
    if (img) ctx.drawImage(img, x, y, cw, ch);
    else {
      ctx.fillStyle = PAPEL;
      ctx.fillRect(x, y, cw, ch);
      ctx.fillStyle = TINTA;
      ctx.font = `18px ${titulo}`;
      ctx.fillText(NOMBRES[datos.tabla[i] - 1] ?? '', x + cw / 2, y + ch / 2);
    }
  });

  const pie = gy + gh;
  ctx.fillStyle = TINTA;
  const quien = datos.estado ? `${datos.apodo}, desde ${datos.estado}` : datos.apodo;
  ajustar(ctx, quien, cuerpo, 44, ANCHO - 180, 'bold');
  ctx.fillText(quien, ANCHO / 2, pie + 70);
  ctx.fillStyle = TINTA_SUAVE;
  ctx.font = `36px ${cuerpo}`;
  ctx.fillText(datos.sitio, ANCHO / 2, pie + 122);
  // El crédito de la voz, discreto, dentro del marco fino.
  ctx.font = `30px ${cuerpo}`;
  ctx.fillText(CREDITO_DOBLAJE, ANCHO / 2, pie + 168);

  return new Promise((resolver, rechazar) => {
    lienzo.toBlob((b) => (b ? resolver(b) : rechazar(new Error('png'))), 'image/png');
  });
}

/**
 * Comparte la imagen con el menú del teléfono; si no se puede compartir archivos, la descarga.
 * Devuelve 'compartida', 'descargada' o 'cancelada'.
 */
export async function compartirResultado(datos) {
  const blob = await dibujarImagen(datos);
  const nombre = archivoCompartir(datos.ronda, datos.lugar);
  const archivo = new File([blob], nombre, { type: 'image/png' });
  const texto = mensajeCompartir({ lugar: datos.lugar, ronda: datos.ronda, url: datos.url });
  if (navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], text: texto });
      return 'compartida';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelada';
      // Otro error (permiso, archivo muy grande): se descarga.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'descargada';
}
