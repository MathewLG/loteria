// Protocolo binario entre la sala y los jugadores. Little-endian.
// Lo importan el servidor, el navegador y los bots.

export const T = {
  ESTADO: 0x10,    // sala → jugador: foto completa (al conectar y al empezar cada ronda)
  CARTA: 0x11,     // sala → todos: carta cantada, 6 bytes
  STATS: 0x12,     // sala → todos: jugadores y ganadores
  RESULTADO: 0x13, // sala → jugador: respuesta a su "¡Lotería!"
  FIN: 0x14,       // sala → todos: fin de ronda y semilla revelada
  ELECCION: 0x15,  // sala → jugador: respuesta a ELIJO, 19 bytes (con el pase)
  GANADORES: 0x16, // sala → todos: al final, los primeros ganadores y cuántos hubo por estado
  TU_ESTADO: 0x17, // sala → jugador: el estado con el que cuenta, 3 bytes
  RELOJ: 0x18,     // sala → quien lo pidió (pruebas de carga): hora de la sala al cantar, 12 bytes
  CUPO: 0x19,      // sala → todos: cuántos lugares ganan en la ronda, 7 bytes
  LOTERIA: 0x20,   // jugador → sala: reclamo con su tabla marcada
  ELIJO: 0x21,     // jugador → sala: elige una de las tablas ofrecidas, 4 bytes
  APODO: 0x22,     // jugador → sala: su apodo cambió, 5 bytes
  MI_ESTADO: 0x23, // jugador → sala: el estado que eligió, 2 bytes
};

export const FASE = { ESPERA: 0, CANTANDO: 1, TERMINADA: 2 };

export const MOTIVO = { OK: 0, INCOMPLETA: 1, YA_GANASTE: 2, FUERA_DE_RONDA: 3, MUY_SEGUIDO: 4, MALFORMADO: 5, ESPECTADOR: 6, DESCALIFICADO: 7 };

/** Posiciones de la tabla: 0 1 2 3 / 4 5 6 7 / 8 9 10 11 / 12 13 14 15.
 *  El juego es "pura llena": solo gana quien llena toda su tabla.
 *  El campo figura se queda en el protocolo por si algún día hay salas con otras figuras. */
export const FIGURAS = [
  { nombre: 'llena', descripcion: 'Gana quien llene toda su tabla', patrones: [0xffff] },
];

export function cumpleFigura(marcadas, figura) {
  const f = FIGURAS[figura];
  return !!f && f.patrones.some((p) => (marcadas & p) === p);
}

/** Máscara de las casillas de una tabla cuya carta ya salió. */
export function mascaraCantadas(tabla, cantadas) {
  const salieron = new Set(cantadas);
  let m = 0;
  tabla.forEach((carta, i) => { if (salieron.has(carta)) m |= 1 << i; });
  return m;
}

// ---- Codificación ----

/*
 * ESTADO, sala → jugador. Little-endian.
 *
 *  byte  campo
 *  0     tipo (0x10)
 *  1-2   ronda (u16)
 *  3     fase (0 espera, 1 cantando, 2 terminada)
 *  4     figura (0 = llena)
 *  5     catálogo: cartas en la baraja (54)
 *  6     n: cartas cantadas hasta ahora
 *  7-10  ms hasta el siguiente evento (u32)
 *  11-14 jugadores conectados (u32)
 *  15-18 ganadores de la ronda (u32)
 *  19-20 tu lugar, 0 si no has ganado (u16)
 *  21    banderas: bit 0 = trae semilla, bit 1 = eres espectador, bit 2 = trae pase (espera y canto, nunca a espectadores),
 *        bit 3 = quedaste descalificado en esta ronda por gritar en falso
 *  22    índice de la tabla elegida (0..2) entre las ofrecidas
 *  23    t: tablas que siguen. 3 en la espera (las ofrecidas, en orden de índice),
 *        1 al cantar o terminar (solo la elegida), 0 si eres espectador
 *  24-25 base: número de carta (0..999) de la primera ofrecida (u16). La carta en juego es
 *        (base + índice) mod 1000; el cliente la guarda para conservarla en la siguiente ronda
 *  26-57 huella SHA-256 de la semilla (32)
 *  ...   16 bytes: tu pase de la ronda, solo si la bandera 2 está prendida (ver ELECCION)
 *  ...   t × 16 bytes: tablas, una carta por byte, en orden de casilla
 *  ...   n bytes: cartas cantadas en orden
 *  ...   32 bytes: semilla, solo si la bandera 0 está prendida (fase terminada)
 */
export const BANDERA = { SEMILLA: 1, ESPECTADOR: 2, PASE: 4, DESCALIFICADO: 8 };
export const LARGO_PASE = 16;
const CABECERA_ESTADO = 26;

export function codificarEstado(e) {
  const conSemilla = e.fase === FASE.TERMINADA && e.semilla;
  const tablas = e.tablas ?? [];
  const conPase = !!e.pase;
  const largo = CABECERA_ESTADO + 32 + (conPase ? LARGO_PASE : 0) + tablas.length * 16 + e.cantadas.length + (conSemilla ? 32 : 0);
  const b = new Uint8Array(largo);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.ESTADO);
  v.setUint16(1, e.ronda, true);
  v.setUint8(3, e.fase);
  v.setUint8(4, e.figura);
  v.setUint8(5, e.catalogo);
  v.setUint8(6, e.cantadas.length);
  v.setUint32(7, e.msSiguiente, true);
  v.setUint32(11, e.jugadores, true);
  v.setUint32(15, e.ganadores, true);
  v.setUint16(19, e.lugar, true);
  v.setUint8(21, (conSemilla ? BANDERA.SEMILLA : 0) | (e.espectador ? BANDERA.ESPECTADOR : 0) | (conPase ? BANDERA.PASE : 0) | (e.descalificado ? BANDERA.DESCALIFICADO : 0));
  v.setUint8(22, e.elegida ?? 0);
  v.setUint8(23, tablas.length);
  v.setUint16(24, e.base ?? 0, true);
  let p = CABECERA_ESTADO;
  b.set(e.huella, p); p += 32;
  if (conPase) { b.set(e.pase, p); p += LARGO_PASE; }
  for (const t of tablas) { b.set(t, p); p += 16; }
  b.set(e.cantadas, p); p += e.cantadas.length;
  if (conSemilla) b.set(e.semilla, p);
  return b;
}

/** ELECCION, sala → jugador: [0x15, ok (1/0), índice que quedó elegido]. */
/*
 * ELECCION, sala → jugador, 19 bytes: [0x15, ok u8, índice elegido u8, pase 16 bytes].
 * Si la sala rechaza el cambio, ok = 0 y vienen el índice y el pase que siguen vigentes.
 *
 * El pase es lo que el jugador guarda para volver a su ronda (también tras recargar la página):
 * al reconectar lo manda en la URL como &c=carta&r=ronda&p=pase en hex, donde carta es el número de
 * carta en juego (base + índice). Son los primeros 16 bytes de
 * SHA-256("pase:" + semilla + ":" + token + ":" + número de carta). Nadie lo puede falsificar porque
 * la semilla es secreta hasta el final de la ronda, y la sala no necesita guardar nada por jugador.
 * Un espectador recibe 16 ceros.
 */
export function codificarEleccion(ok, indice, pase) {
  const b = new Uint8Array(3 + LARGO_PASE);
  b[0] = T.ELECCION;
  b[1] = ok ? 1 : 0;
  b[2] = indice;
  if (pase) b.set(pase, 3);
  return b;
}

/** ELIJO, jugador → sala: [0x21, ronda u16, índice 0..2]. */
export function codificarElijo(ronda, indice) {
  const b = new Uint8Array(4);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.ELIJO);
  v.setUint16(1, ronda, true);
  v.setUint8(3, indice);
  return b;
}

/** El byte de tiempo de CARTA va en unidades de 200 ms: alcanza hasta 51 s. */
export const UNIDAD_TIEMPO_CARTA = 200;
export const MAX_MS_CARTA = 255 * UNIDAD_TIEMPO_CARTA;

export function codificarCarta(ronda, indice, carta, msSiguiente) {
  const b = new Uint8Array(6);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.CARTA);
  v.setUint16(1, ronda, true);
  v.setUint8(3, indice);
  v.setUint8(4, carta);
  v.setUint8(5, Math.min(255, Math.round(msSiguiente / UNIDAD_TIEMPO_CARTA)));
  return b;
}

export function codificarStats(jugadores, ganadores) {
  const b = new Uint8Array(9);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.STATS);
  v.setUint32(1, jugadores, true);
  v.setUint32(5, ganadores, true);
  return b;
}

export function codificarResultado(ok, motivo, lugar) {
  const b = new Uint8Array(5);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.RESULTADO);
  v.setUint8(1, ok ? 1 : 0);
  v.setUint8(2, motivo);
  v.setUint16(3, lugar, true);
  return b;
}

export function codificarFin(ronda, ganadores, semilla, msSiguiente) {
  const b = new Uint8Array(43);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.FIN);
  v.setUint16(1, ronda, true);
  v.setUint32(3, ganadores, true);
  v.setUint32(7, msSiguiente, true);
  b.set(semilla, 11);
  return b;
}

/** Cuántos ganadores trae GANADORES con su apodo; de los demás solo se cuentan. */
export const MAX_GANADORES_LISTA = 10;
/** Código de apodo de quien no mandó uno (un cliente viejo): se muestra como "Jugador". */
export const SIN_APODO = 0xffffffff;
const BYTES_POR_GANADOR = 7;

/*
 * GANADORES, sala → todos, justo después de FIN. Little-endian.
 *  0     tipo (0x16)
 *  1-2   ronda (u16)
 *  3-6   ganadores en total (u32)
 *  7     k: ganadores que siguen con su apodo, los primeros por lugar (≤ 10)
 *  ...   k × 7 bytes: lugar (u16), código de apodo (u32, ver apodos.js) y estado (u8, 0 = fuera o sin dato)
 *  ...   e × 2 bytes: ganadores por estado (u16), e = 33: [0] fuera de México o sin dato, [1..32] estados
 */
export function codificarGanadores(ronda, total, lista, porEstado) {
  const k = Math.min(lista.length, MAX_GANADORES_LISTA);
  const b = new Uint8Array(8 + k * BYTES_POR_GANADOR + porEstado.length * 2);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.GANADORES);
  v.setUint16(1, ronda, true);
  v.setUint32(3, total, true);
  v.setUint8(7, k);
  let p = 8;
  for (const g of lista.slice(0, k)) {
    v.setUint16(p, g.lugar, true);
    v.setUint32(p + 2, g.apodo >>> 0, true);
    v.setUint8(p + 6, g.estado ?? 0);
    p += BYTES_POR_GANADOR;
  }
  for (const n of porEstado) { v.setUint16(p, Math.min(n, 0xffff), true); p += 2; }
  return b;
}

/**
 * TU_ESTADO, sala → jugador: [0x17, estado u8, elegido u8]. estado es 1..32, o 0 si es de fuera
 * de México, no se sabe o prefirió no decir. elegido = 1 si lo eligió el jugador, 0 si es el que
 * Cloudflare dedujo de la conexión.
 */
export function codificarTuEstado(estado, elegido) {
  return Uint8Array.of(T.TU_ESTADO, estado, elegido ? 1 : 0);
}

/**
 * RELOJ, sala → quien conectó con reloj=1: [0x18, ronda u16, indice u8, ms f64].
 * La hora de la sala (ms desde 1970) al mandar la carta `indice`. Va aparte para que la carta
 * siga pesando 6 bytes y los jugadores no reciban nada de más: solo lo pide la prueba de carga,
 * para medir la latencia de punta a punta (T-02.2).
 */
export function codificarReloj(ronda, indice, ms) {
  const b = new Uint8Array(12);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.RELOJ);
  v.setUint16(1, ronda, true);
  v.setUint8(3, indice);
  v.setFloat64(4, ms, true);
  return b;
}

/**
 * Ganan los primeros lugares que caben en el 10% de los jugadores de la ronda, al menos uno:
 * con 2 jugadores gana el primero; con 500, los primeros 50. Los demás que llenan su carta
 * reciben su lugar, sin celebración.
 */
export const PORCION_GANADORA = 0.1;

/** Cuántos lugares ganan con `jugadores` en la ronda. */
export function cupoDeGanadores(jugadores) {
  return Math.max(1, Math.ceil(jugadores * PORCION_GANADORA));
}

/** CUPO, sala → todos: [0x19, ronda u16, cupo u32]. Se fija al cantar la primera carta. */
export function codificarCupo(ronda, cupo) {
  const b = new Uint8Array(7);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.CUPO);
  v.setUint16(1, ronda, true);
  v.setUint32(3, cupo, true);
  return b;
}

/** MI_ESTADO, jugador → sala: [0x23, estado u8], 0..32 (0 = prefiero no decir). */
export function codificarMiEstado(estado) {
  return Uint8Array.of(T.MI_ESTADO, estado);
}

/** APODO, jugador → sala: [0x22, código de apodo u32]. */
export function codificarApodo(codigo) {
  const b = new Uint8Array(5);
  b[0] = T.APODO;
  new DataView(b.buffer).setUint32(1, codigo >>> 0, true);
  return b;
}

export function codificarLoteria(ronda, marcadas) {
  const b = new Uint8Array(5);
  const v = new DataView(b.buffer);
  v.setUint8(0, T.LOTERIA);
  v.setUint16(1, ronda, true);
  v.setUint16(3, marcadas, true);
  return b;
}

// ---- Decodificación ----

/** Devuelve el mensaje como objeto, o null si viene mal formado. */
export function decodificar(datos) {
  const b = datos instanceof Uint8Array ? datos : new Uint8Array(datos);
  if (b.length < 1) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tipo = b[0];
  try {
    switch (tipo) {
      case T.ESTADO: {
        if (b.length < CABECERA_ESTADO + 32) return null;
        const n = v.getUint8(6);
        const banderas = v.getUint8(21);
        const conSemilla = (banderas & BANDERA.SEMILLA) !== 0;
        const conPase = (banderas & BANDERA.PASE) !== 0;
        const elegida = v.getUint8(22);
        const base = v.getUint16(24, true);
        const t = v.getUint8(23);
        const esperado = CABECERA_ESTADO + 32 + (conPase ? LARGO_PASE : 0) + t * 16 + n + (conSemilla ? 32 : 0);
        if (b.length !== esperado || t > 3) return null;
        let p = CABECERA_ESTADO;
        const huella = b.slice(p, p + 32); p += 32;
        const pase = conPase ? b.slice(p, p + LARGO_PASE) : null;
        if (conPase) p += LARGO_PASE;
        const tablas = [];
        for (let k = 0; k < t; k++) { tablas.push(Array.from(b.slice(p, p + 16))); p += 16; }
        const cantadas = Array.from(b.slice(p, p + n)); p += n;
        const semilla = conSemilla ? b.slice(p, p + 32) : null;
        // `tabla` es la tabla con la que juegas: la elegida entre las ofrecidas, o la única que llega.
        const tabla = t === 3 ? tablas[elegida] ?? tablas[0] : tablas[0] ?? [];
        return {
          tipo, ronda: v.getUint16(1, true), fase: v.getUint8(3), figura: v.getUint8(4),
          catalogo: v.getUint8(5), msSiguiente: v.getUint32(7, true), jugadores: v.getUint32(11, true),
          ganadores: v.getUint32(15, true), lugar: v.getUint16(19, true),
          espectador: (banderas & BANDERA.ESPECTADOR) !== 0, descalificado: (banderas & BANDERA.DESCALIFICADO) !== 0, elegida, base, numeroCarta: (base + elegida) % 1000, tablas, tabla, huella, pase, cantadas, semilla,
        };
      }
      case T.ELECCION: {
        if (b.length !== 3 + LARGO_PASE) return null;
        const pase = b.slice(3);
        return { tipo, ok: b[1] === 1, indice: b[2], pase: pase.some((x) => x !== 0) ? pase : null };
      }
      case T.ELIJO:
        if (b.length !== 4) return null;
        return { tipo, ronda: v.getUint16(1, true), indice: b[3] };
      case T.CARTA:
        if (b.length !== 6) return null;
        return { tipo, ronda: v.getUint16(1, true), indice: b[3], carta: b[4], msSiguiente: b[5] * UNIDAD_TIEMPO_CARTA };
      case T.STATS:
        if (b.length !== 9) return null;
        return { tipo, jugadores: v.getUint32(1, true), ganadores: v.getUint32(5, true) };
      case T.RESULTADO:
        if (b.length !== 5) return null;
        return { tipo, ok: b[1] === 1, motivo: b[2], lugar: v.getUint16(3, true) };
      case T.FIN:
        if (b.length !== 43) return null;
        return {
          tipo, ronda: v.getUint16(1, true), ganadores: v.getUint32(3, true),
          msSiguiente: v.getUint32(7, true), semilla: b.slice(11, 43),
        };
      case T.GANADORES: {
        if (b.length < 8) return null;
        const k = b[7];
        const resto = b.length - 8 - k * BYTES_POR_GANADOR;
        if (k > MAX_GANADORES_LISTA || resto < 0 || resto % 2 !== 0) return null;
        const lista = [];
        let p = 8;
        for (let i = 0; i < k; i++) {
          lista.push({ lugar: v.getUint16(p, true), apodo: v.getUint32(p + 2, true), estado: b[p + 6] });
          p += BYTES_POR_GANADOR;
        }
        const porEstado = [];
        for (; p < b.length; p += 2) porEstado.push(v.getUint16(p, true));
        return { tipo, ronda: v.getUint16(1, true), total: v.getUint32(3, true), lista, porEstado };
      }
      case T.TU_ESTADO:
        if (b.length !== 3) return null;
        return { tipo, estado: b[1], elegido: b[2] === 1 };
      case T.RELOJ:
        if (b.length !== 12) return null;
        return { tipo, ronda: v.getUint16(1, true), indice: b[3], ms: v.getFloat64(4, true) };
      case T.CUPO:
        if (b.length !== 7) return null;
        return { tipo, ronda: v.getUint16(1, true), cupo: v.getUint32(3, true) };
      case T.MI_ESTADO:
        if (b.length !== 2) return null;
        return { tipo, estado: b[1] };
      case T.APODO:
        if (b.length !== 5) return null;
        return { tipo, apodo: v.getUint32(1, true) };
      case T.LOTERIA:
        if (b.length !== 5) return null;
        return { tipo, ronda: v.getUint16(1, true), marcadas: v.getUint16(3, true) };
      default:
        return null;
    }
  } catch {
    return null;
  }
}
