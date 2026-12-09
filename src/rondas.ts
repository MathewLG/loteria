// Registro de rondas terminadas, para verificarlas después (HU-10).
//
// Hay dos lugares donde guardarlo:
// - R2, si el binding RONDAS existe. Activarlo pide registrar una tarjeta en Cloudflare.
// - El almacenamiento SQLite del propio Durable Object, incluido en el plan gratuito. Guarda
//   las últimas MAX_RONDAS_SALA rondas (unas 400 B cada una) con una sola escritura por ronda.
//
// Las dos dan las mismas respuestas a /api/rondas/{ultima | recientes | AAAA-MM-DD/ronda-huella8}.

import type { RegistroRonda } from './motor.ts';

/** Una clave como 2026-12-08/815-a1b2c3d4. */
export const CLAVE_RONDA = /^\d{4}-\d{2}-\d{2}\/\d{1,5}-[0-9a-f]{8}$/;
/** Cuántas rondas se ofrecen en el selector de verificar.html. */
export const RONDAS_RECIENTES = 20;
/** Cuántas rondas guarda la sala sin R2: a unos 6 minutos por ronda, más de un día. */
export const MAX_RONDAS_SALA = 300;

export interface EntradaReciente {
  clave: string;
  ronda: number;
  fecha: string;
  ganadores: number;
}

/** La clave de una ronda: día en que terminó (UTC), número de ronda y los primeros 8 de la huella. */
export function claveDe(r: RegistroRonda): string {
  return `${new Date(r.fin).toISOString().slice(0, 10)}/${r.ronda}-${r.huella.slice(0, 8)}`;
}

export function cuerpoDe(r: RegistroRonda): string {
  return JSON.stringify({ ...r, clave: claveDe(r) });
}

export function entradaDe(r: RegistroRonda): EntradaReciente {
  return { clave: claveDe(r), ronda: r.ronda, fecha: new Date(r.fin).toISOString(), ganadores: r.ganadores };
}

export function respuestaJson(cuerpo: string | null, status = 200): Response {
  return new Response(cuerpo ?? JSON.stringify({ error: 'No encontrado' }), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=60' : 'no-store' },
  });
}

/** Lo que va después de /api/rondas/: 'ultima', 'recientes', una clave válida o null. */
export function pedidoDe(url: URL): string | null {
  let resto: string;
  try {
    resto = decodeURIComponent(url.pathname.slice('/api/rondas/'.length));
  } catch {
    return null; // un % mal formado
  }
  return resto === 'ultima' || resto === 'recientes' || CLAVE_RONDA.test(resto) ? resto : null;
}

// ---- En R2 ----

export async function guardarEnR2(r2: R2Bucket, registro: RegistroRonda): Promise<void> {
  const clave = claveDe(registro);
  const cuerpo = cuerpoDe(registro);
  const opciones = { httpMetadata: { contentType: 'application/json' } };
  await r2.put(`rondas/${clave}.json`, cuerpo, opciones);
  await r2.put('rondas/ultima.json', cuerpo, opciones);
  const previo = await r2.get('rondas/recientes.json');
  const lista: EntradaReciente[] = previo ? await previo.json() : [];
  await r2.put('rondas/recientes.json', JSON.stringify([entradaDe(registro), ...lista].slice(0, RONDAS_RECIENTES)), opciones);
}

export async function leerDeR2(r2: R2Bucket, pedido: string): Promise<Response> {
  const objeto = await r2.get(pedido === 'ultima' ? 'rondas/ultima.json' : pedido === 'recientes' ? 'rondas/recientes.json' : `rondas/${pedido}.json`);
  if (objeto) return respuestaJson(await objeto.text());
  return pedido === 'recientes' ? respuestaJson('[]') : respuestaJson(null, 404);
}

// ---- En la sala ----

/** Lo mínimo del almacenamiento de un Durable Object que hace falta aquí; así se puede probar sin Cloudflare. */
export interface AlmacenSala {
  get<V>(clave: string): Promise<V | undefined>;
  put(entradas: Record<string, unknown>): Promise<void>;
  delete(claves: string[]): Promise<number>;
}

/** Un AlmacenSala en memoria: para el servidor con Bun y las pruebas. */
export function almacenEnMemoria(): AlmacenSala & { filas: Map<string, unknown> } {
  const filas = new Map<string, unknown>();
  return {
    filas,
    get: async <V>(clave: string) => structuredClone(filas.get(clave)) as V | undefined,
    put: async (entradas) => { for (const [k, v] of Object.entries(entradas)) filas.set(k, structuredClone(v)); },
    delete: async (claves) => { let n = 0; for (const k of claves) if (filas.delete(k)) n += 1; return n; },
  };
}

const CLAVE_INDICE = 'rondas:indice';
const claveFila = (clave: string) => `ronda:${clave}`;

/**
 * Guarda la ronda y el índice en una sola escritura, y borra las que pasan de MAX_RONDAS_SALA.
 * El índice va de la más nueva a la más vieja.
 */
export async function guardarEnSala(almacen: AlmacenSala, registro: RegistroRonda, maximo = MAX_RONDAS_SALA): Promise<void> {
  const indice = (await almacen.get<EntradaReciente[]>(CLAVE_INDICE)) ?? [];
  const nuevo = [entradaDe(registro), ...indice.filter((e) => e.clave !== claveDe(registro))];
  const sobran = nuevo.splice(maximo);
  await almacen.put({ [claveFila(claveDe(registro))]: cuerpoDe(registro), [CLAVE_INDICE]: nuevo });
  if (sobran.length) await almacen.delete(sobran.map((e) => claveFila(e.clave)));
}

export async function leerDeSala(almacen: AlmacenSala, pedido: string): Promise<Response> {
  const indice = (await almacen.get<EntradaReciente[]>(CLAVE_INDICE)) ?? [];
  if (pedido === 'recientes') return respuestaJson(JSON.stringify(indice.slice(0, RONDAS_RECIENTES)));
  const clave = pedido === 'ultima' ? indice[0]?.clave : pedido;
  const cuerpo = clave ? await almacen.get<string>(claveFila(clave)) : undefined;
  return respuestaJson(cuerpo ?? null, cuerpo ? 200 : 404);
}
