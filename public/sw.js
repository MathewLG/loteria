// Service worker: guarda el juego en el teléfono para que abra y se juegue sin internet.
//
// Con internet todo se pide a la red primero y la copia guardada se actualiza: así el juego
// siempre habla con la versión de la sala que está en línea. Sin internet se usa la copia.
// La sala en vivo (/ws) y los registros de rondas (/api/) nunca se guardan.
//
// La lista de archivos y la versión las escribe scripts/construir.mjs en /generado/archivos.js.
importScripts('/generado/archivos.js');

const PREFIJO = 'loteria-';
const CACHE = `${PREFIJO}${self.VERSION}`;

self.addEventListener('install', (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' salta la caché HTTP: la copia sale de la red, igual a lo publicado.
    await cache.addAll(self.ARCHIVOS.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith(PREFIJO) && nombre !== CACHE) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

/** /verificar.html y /verificar son la misma página (Cloudflare redirige la primera). */
function sinHtml(url) {
  const u = new URL(url);
  if (u.pathname === '/index.html') u.pathname = '/';
  else if (u.pathname.endsWith('.html')) u.pathname = u.pathname.slice(0, -'.html'.length);
  return u.href;
}

async function redPrimero(peticion) {
  const cache = await caches.open(CACHE);
  try {
    const respuesta = await fetch(peticion);
    // Solo respuestas completas y del mismo sitio; una redirección se guardaría rota.
    if (respuesta.ok && respuesta.type === 'basic' && !respuesta.redirected) {
      cache.put(peticion.mode === 'navigate' ? sinHtml(peticion.url) : peticion, respuesta.clone());
    }
    return respuesta;
  } catch {
    const pagina = peticion.mode === 'navigate';
    const guardada = await cache.match(pagina ? sinHtml(peticion.url) : peticion, { ignoreSearch: pagina });
    if (guardada) return guardada;
    // Una página que no está guardada: mejor el juego que el aviso del navegador.
    if (pagina) return (await cache.match('/')) ?? Response.error();
    return Response.error();
  }
}

self.addEventListener('fetch', (evento) => {
  const peticion = evento.request;
  if (peticion.method !== 'GET') return;
  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/ws' || url.pathname.startsWith('/api/')) return;
  evento.respondWith(redPrimero(peticion));
});
