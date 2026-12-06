// La sala sin internet: el mismo motor que corre en Cloudflare (src/motor.ts, compilado a
// /generado/motor.js), corriendo en el teléfono, con jugadores simulados (bot.js) para que
// haya contra quién jugar. Al juego le entrega un objeto con la misma forma que un WebSocket,
// así que app.js habla con ella igual que con la sala de verdad.

import { decodificar } from './protocolo.js';
import { aHex } from './baraja.js';
import { codigoDeApodo, generarApodo } from './apodos.js';
import { ESTADOS } from './estados.js';
import { crearBot } from './bot.js';
import { NUMERO_BOTS, VELOCIDADES, velocidadValida } from './velocidades.js';

/** Los mismos tiempos que la sala de verdad (wrangler.jsonc, sección vars). */
export const CONFIG_LOCAL = { esperaMs: 10000, cartaMs: 6000, finMs: 12000, graciaMs: 10000, catalogo: 54 };


/**
 * @param {{ Motor: any, reanudarDeUrl: (u: URL) => any, origenDe: (u: URL) => any }} motor módulo del motor
 * @param {{ bots?: number, velocidad?: string, config?: object, aleatorio?: () => number }} [opciones]
 *   config gana sobre la velocidad (lo usan las pruebas para rondas muy cortas).
 */
export function crearSalaLocal(motor, opciones = {}) {
  const aleatorio = opciones.aleatorio ?? Math.random;
  const velocidad = VELOCIDADES[velocidadValida(opciones.velocidad)];
  const config = { ...CONFIG_LOCAL, cartaMs: velocidad.cartaMs, graciaMs: velocidad.graciaMs, ...opciones.config };
  const numeroBots = opciones.bots ?? NUMERO_BOTS;
  /** @type {Set<any>} */
  const conexiones = new Set();
  const almacen = new Map();
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const temporizadores = new Set();
  let alarma = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined);
  let alarmaPendiente = false;
  let cerrada = false;

  /** Como setTimeout, pero se cancela todo al cerrar la sala. */
  function programar(fn, ms) {
    if (cerrada) return;
    const t = setTimeout(() => {
      temporizadores.delete(t);
      if (!cerrada) fn();
    }, ms);
    temporizadores.add(t);
  }

  const sala = new motor.Motor(
    {
      conexiones: () => [...conexiones],
      programarAlarma: async (enMs) => {
        clearTimeout(alarma);
        if (cerrada) return;
        alarmaPendiente = true;
        alarma = setTimeout(() => {
          alarmaPendiente = false;
          if (!cerrada) sala.alarma().catch(console.error);
        }, enMs);
      },
      hayAlarma: async () => alarmaPendiente,
      leer: async (clave) => structuredClone(almacen.get(clave)),
      escribir: async (clave, valor) => { almacen.set(clave, structuredClone(valor)); },
      leerPrefijo: async (prefijo) => {
        const m = new Map();
        for (const [clave, valor] of almacen) if (clave.startsWith(prefijo)) m.set(clave, structuredClone(valor));
        return m;
      },
      borrarPrefijo: async (prefijo) => {
        for (const clave of [...almacen.keys()]) if (clave.startsWith(prefijo)) almacen.delete(clave);
      },
      ahora: () => Date.now(),
      aleatorio: (n) => crypto.getRandomValues(new Uint8Array(n)),
    },
    config,
  );

  /** Una conexión del motor. `alRecibir` recibe cada mensaje que la sala le manda. */
  function nuevaConexion(alRecibir) {
    let adjunto = null;
    return {
      enviar: (datos) => {
        // Una copia y un turno después, como por la red: el motor no espera a que se procese.
        const copia = datos.slice();
        programar(() => alRecibir(copia), 0);
      },
      adjunto: () => adjunto,
      guardarAdjunto: (a) => { adjunto = { ...a }; },
    };
  }

  const ficha = () => aHex(crypto.getRandomValues(new Uint8Array(16)));

  function sumarBot() {
    let conexion;
    const bot = crearBot({
      enviar: (datos) => { if (conexiones.has(conexion)) sala.mensaje(conexion, datos).catch(console.error); },
      programar,
      aleatorio,
      ritmo: velocidad.ritmo,
    });
    conexion = nuevaConexion((datos) => {
      const m = decodificar(datos);
      if (m) bot.recibir(m);
    });
    // Cada bot con apodo y estado, para que la lista y el mapa de ganadores tengan qué mostrar.
    const apodo = codigoDeApodo(generarApodo(aleatorio));
    const estado = aleatorio() < 0.1 ? 0 : 1 + Math.floor(aleatorio() * ESTADOS.length);
    const url = new URL(`ws://local/ws?t=${ficha()}${bot.vuelta()}&a=${apodo}&e=${estado}`);
    conexiones.add(conexion);
    return sala.conectar(conexion, url.searchParams.get('t'), motor.reanudarDeUrl(url), motor.origenDe(url));
  }

  /** Un objeto con la forma de un WebSocket conectado a esta sala. */
  class SocketLocal extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    /** @param {string} direccion la misma URL que se usaría con la sala de verdad */
    constructor(direccion) {
      super();
      this.readyState = SocketLocal.CONNECTING;
      this.binaryType = 'arraybuffer';
      const url = new URL(direccion, 'ws://local/');
      this.conexion = nuevaConexion((datos) => {
        if (this.readyState === SocketLocal.OPEN) this.dispatchEvent(new MessageEvent('message', { data: datos.buffer }));
      });
      programar(async () => {
        if (this.readyState !== SocketLocal.CONNECTING) return;
        this.readyState = SocketLocal.OPEN;
        this.dispatchEvent(new Event('open'));
        conexiones.add(this.conexion);
        await sala.conectar(this.conexion, url.searchParams.get('t') ?? '', motor.reanudarDeUrl(url), motor.origenDe(url));
      }, 0);
    }

    /** @param {Uint8Array | ArrayBuffer} datos */
    send(datos) {
      if (this.readyState !== SocketLocal.OPEN) return;
      const copia = datos instanceof Uint8Array ? datos.slice() : new Uint8Array(datos.slice(0));
      programar(() => { sala.mensaje(this.conexion, copia).catch(console.error); }, 0);
    }

    close() {
      if (this.readyState === SocketLocal.CLOSED) return;
      this.readyState = SocketLocal.CLOSED;
      conexiones.delete(this.conexion);
      setTimeout(() => this.dispatchEvent(new Event('close')), 0);
    }
  }

  // Los bots entran poco a poco, como en una sala de verdad.
  for (let i = 0; i < numeroBots; i++) programar(() => { sumarBot().catch(console.error); }, 50 + i * 120);

  return {
    numeroBots,
    velocidad: velocidadValida(opciones.velocidad),
    /** @param {string} direccion */
    socket: (direccion) => new SocketLocal(direccion),
    /** Apaga la sala: sin alarmas, sin bots, sin mensajes pendientes. */
    cerrar() {
      cerrada = true;
      clearTimeout(alarma);
      for (const t of temporizadores) clearTimeout(t);
      temporizadores.clear();
      conexiones.clear();
    },
  };
}

/**
 * Para el juego: carga el motor (que el service worker ya guardó en el teléfono) y abre la sala.
 * @param {string} [velocidad] una de VELOCIDADES
 */
export async function abrirSalaLocal(velocidad) {
  const motor = await import('../generado/motor.js');
  return crearSalaLocal(motor, { velocidad });
}
