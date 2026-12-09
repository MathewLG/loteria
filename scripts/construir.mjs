// Prepara lo que el navegador necesita para jugar sin internet. Escribe public/generado/:
//   motor.js     las reglas de la sala (src/motor.ts) en JavaScript, para la sala local
//   archivos.js  la lista de archivos que el service worker guarda en el teléfono, con
//                una versión que cambia cuando cambia cualquiera de ellos
// Lo corren solos `npm run dev`, `npm run deploy` (wrangler, sección build) y `npm test`.
// public/generado/ no va en el repositorio.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { transform } from 'esbuild';

const RAIZ = new URL('..', import.meta.url).pathname;
const PUBLICO = join(RAIZ, 'public');
const GENERADO = join(PUBLICO, 'generado');

// Archivos de public/ que no se guardan en el teléfono: el propio service worker
// (el navegador lo maneja aparte), su lista y las licencias de las fuentes.
// _headers lo lee Cloudflare y no lo sirve: si entrara en la lista, el service worker no se instalaría.
// La voz (/voz/) viene en dos formatos y cada teléfono usa uno solo: no se guarda al instalar,
// sino cuando el juego la pide (voz.js la baja completa la primera vez que suena el gritón).
const FUERA = [/^sw\.js$/, /^_headers$/, /^generado\/archivos\.js$/, /\.txt$/, /(^|\/)\./, /^voz\//];

/** motor.ts sin tipos. Sus importaciones apuntan a ../public/js/, que desde /generado/ es ../js/. */
export async function compilarMotor() {
  const fuente = await readFile(join(RAIZ, 'src', 'motor.ts'), 'utf8');
  const { code } = await transform(fuente, { loader: 'ts', format: 'esm', target: 'es2022' });
  const js = code.replaceAll("'../public/js/", "'../js/").replaceAll('"../public/js/', '"../js/');
  if (js.includes('public/js/')) throw new Error('motor.js quedó con una importación que el navegador no encuentra');
  return `// Generado por scripts/construir.mjs a partir de src/motor.ts. No lo edites.\n${js}`;
}

async function listar(dir) {
  const salida = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) salida.push(...(await listar(ruta)));
    else salida.push(ruta);
  }
  return salida;
}

/**
 * La dirección con la que el navegador pide cada archivo. Cloudflare sirve las páginas
 * sin .html (/verificar.html redirige a /verificar) e index.html como /.
 */
export const direccionDe = (ruta) => {
  const r = `/${ruta.split(sep).join('/')}`;
  if (r === '/index.html') return '/';
  return r.endsWith('.html') ? r.slice(0, -'.html'.length) : r;
};

export async function construir() {
  await mkdir(GENERADO, { recursive: true });
  await writeFile(join(GENERADO, 'motor.js'), await compilarMotor());

  const rutas = (await listar(PUBLICO))
    .map((r) => relative(PUBLICO, r))
    .filter((r) => !FUERA.some((x) => x.test(r.split(sep).join('/'))))
    .sort();
  const huella = createHash('sha256');
  for (const r of rutas) huella.update(r).update(await readFile(join(PUBLICO, r)));
  const version = huella.digest('hex').slice(0, 12);
  const archivos = rutas.map(direccionDe);
  await writeFile(join(GENERADO, 'archivos.js'),
    `// Generado por scripts/construir.mjs. No lo edites.\nself.VERSION = '${version}';\nself.ARCHIVOS = ${JSON.stringify(archivos, null, 2)};\n`);
  return { version, archivos };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { version, archivos } = await construir();
  console.log(`public/generado listo: ${archivos.length} archivos para guardar sin internet, versión ${version}`);
}
