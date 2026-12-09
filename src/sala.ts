// Adaptador del motor a un Durable Object con WebSockets hibernables:
// mientras nadie manda nada, el objeto puede dormir sin cerrar las conexiones.

import { DurableObject } from 'cloudflare:workers';
import { CIERRE_ABUSO, Motor, TOKEN_VALIDO, origenDe, reanudarDeUrl, type Adjunto, type Conexion, type Config } from './motor.ts';
import { guardarEnR2, guardarEnSala, leerDeSala, pedidoDe, respuestaJson } from './rondas.ts';

export interface Env {
  SALA: DurableObjectNamespace<Sala>;
  RONDAS?: R2Bucket;
  ESPERA_MS?: string;
  CARTA_MS?: string;
  FIN_MS?: string;
  GRACIA_MS?: string;
  CUPO?: string;
  CUOTA_DIARIA?: string;
  UMBRAL_CUOTA?: string;
}

// 54 cartas, con los nombres y el orden de la baraja tradicional.
const CATALOGO = 54;

function numero(valor: string | undefined, porDefecto: number): number {
  const n = Number(valor);
  return valor !== undefined && Number.isFinite(n) ? n : porDefecto;
}

function config(env: Env): Config {
  return {
    esperaMs: numero(env.ESPERA_MS, 10000),
    cartaMs: numero(env.CARTA_MS, 6000),
    finMs: numero(env.FIN_MS, 12000),
    graciaMs: numero(env.GRACIA_MS, 10000),
    catalogo: CATALOGO,
    cupo: numero(env.CUPO, 5000),
    cuotaDiaria: numero(env.CUOTA_DIARIA, 100_000),
    umbralCuota: numero(env.UMBRAL_CUOTA, 0.9),
  };
}

/** Etiqueta de las conexiones que pidieron la hora de la sala con cada carta (reloj=1). */
const ETIQUETA_RELOJ = 'reloj';

function conexionDe(ws: WebSocket): Conexion {
  return {
    enviar(datos) {
      try { ws.send(datos); } catch { /* la conexión ya se cerró */ }
    },
    adjunto: () => (ws.deserializeAttachment() as Adjunto | null) ?? null,
    guardarAdjunto: (a) => ws.serializeAttachment(a),
    cerrar(codigo, razon) {
      try { ws.close(codigo, razon); } catch { /* ya cerrada */ }
    },
  };
}

export class Sala extends DurableObject<Env> {
  private motor: Motor;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const almacen = ctx.storage;
    const rondas = env.RONDAS;
    this.motor = new Motor(
      {
        conexiones: () => ctx.getWebSockets().map(conexionDe),
        // La etiqueta se pone al aceptar la conexión; así no se lee el adjunto de cada jugador por carta.
        conexionesConReloj: () => ctx.getWebSockets(ETIQUETA_RELOJ).map(conexionDe),
        programarAlarma: async (enMs) => { await almacen.setAlarm(Date.now() + enMs); },
        hayAlarma: async () => (await almacen.getAlarm()) !== null,
        leer: (clave) => almacen.get(clave),
        escribir: (clave, valor) => almacen.put(clave, valor),
        leerPrefijo: async <V>(prefijo: string) => (await almacen.list<V>({ prefix: prefijo })) as Map<string, V>,
        borrarPrefijo: async (prefijo) => {
          const claves = [...(await almacen.list({ prefix: prefijo })).keys()];
          for (let i = 0; i < claves.length; i += 128) await almacen.delete(claves.slice(i, i + 128));
        },
        ahora: () => Date.now(),
        aleatorio: (n) => crypto.getRandomValues(new Uint8Array(n)),
        // Workers Logs guarda cada objeto con sus campos, para buscar y graficar (wrangler.jsonc).
        // Las alertas de cuota van como advertencia, para filtrarlas por nivel.
        registrar: (evento) => { if (evento.evento === 'cuota') console.warn(evento); else console.log(evento); },
        // Con R2 el registro va ahí; sin R2, al almacenamiento de la propia sala (src/rondas.ts).
        guardarRonda: rondas
          ? (registro) => guardarEnR2(rondas, registro)
          : (registro) => guardarEnSala(almacen, registro),
      },
      config(env),
    );
  }

  async fetch(peticion: Request): Promise<Response> {
    const url = new URL(peticion.url);
    // Sin R2, el Worker manda aquí las consultas de rondas pasadas. No cuentan como entrada a la sala.
    if (url.pathname.startsWith('/api/rondas/')) {
      const pedido = pedidoDe(url);
      await this.motor.contarConsulta();
      return pedido ? leerDeSala(this.ctx.storage, pedido) : respuestaJson(null, 404);
    }
    const token = url.searchParams.get('t') ?? '';
    if (!TOKEN_VALIDO.test(token)) return new Response('Token inválido', { status: 400 });

    const rechazo = await this.motor.admitir();
    if (rechazo) {
      return new Response(JSON.stringify(rechazo), {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(Math.ceil(rechazo.reintentarEnMs / 1000)),
        },
      });
    }

    // La admisión va antes de exigir WebSocket: el cliente consulta /ws con fetch
    // para leer el 503 de sala llena, que un WebSocket fallido no deja ver.
    if (peticion.headers.get('Upgrade') !== 'websocket') {
      return new Response(null, { status: 204 });
    }

    const par = new WebSocketPair();
    const [cliente, servidor] = [par[0], par[1]];
    // El estado sale de la ubicación aproximada que Cloudflare deduce de la conexión; no se guarda,
    // vive en la conexión y solo se usa en la pantalla de ganadores.
    const cf = peticion.cf as { country?: string; regionCode?: string } | undefined;
    const origen = origenDe(url, cf?.country, cf?.regionCode);
    this.ctx.acceptWebSocket(servidor, origen.reloj ? [ETIQUETA_RELOJ] : []);
    await this.motor.conectar(conexionDe(servidor), token, reanudarDeUrl(url), origen);
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws: WebSocket, mensaje: string | ArrayBuffer): Promise<void> {
    // El protocolo es binario: un mensaje de texto no viene del juego.
    if (typeof mensaje === 'string') {
      try { ws.close(CIERRE_ABUSO, 'mensaje no válido'); } catch { /* ya cerrada */ }
      return;
    }
    await this.motor.mensaje(conexionDe(ws), new Uint8Array(mensaje));
  }

  async webSocketClose(ws: WebSocket, codigo: number): Promise<void> {
    try { ws.close(codigo === 1005 ? 1000 : codigo, 'adiós'); } catch { /* ya cerrada */ }
  }

  async alarm(): Promise<void> {
    await this.motor.alarma();
  }
}
