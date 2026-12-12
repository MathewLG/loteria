import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Motor, origenDe, type Adjunto, type Conexion, type Entorno, type Origen } from '../src/motor.ts';
import {
  FASE, FIGURAS, MOTIVO, SIN_APODO, T, codificarApodo, codificarLoteria, codificarMiEstado, decodificar, mascaraCantadas,
  cupoDeGanadores,
} from '../public/js/protocolo.js';
import { aHex, barajar, sha256 } from '../public/js/baraja.js';
import { apodoDeCodigo, codigoDeApodo } from '../public/js/apodos.js';
import { estadoDe } from '../public/js/estados.js';

class ConexionFalsa implements Conexion {
  recibidos: any[] = [];
  private a: Adjunto | null = null;
  enviar(datos: Uint8Array) { this.recibidos.push(decodificar(datos)); }
  adjunto() { return this.a ? { ...this.a } : null; }
  guardarAdjunto(a: Adjunto) { this.a = { ...a }; }
  ultimo(tipo: number) { return [...this.recibidos].reverse().find((m) => m.tipo === tipo); }
}

function crearSala(catalogo = 16) {
  const conexiones: ConexionFalsa[] = [];
  const almacen = new Map<string, unknown>();
  let alarma = false;
  let reloj = 1_000_000;
  const entorno: Entorno = {
    conexiones: () => conexiones,
    programarAlarma: async () => { alarma = true; },
    hayAlarma: async () => alarma,
    leer: async (k) => structuredClone(almacen.get(k)) as any,
    escribir: async (k, v) => { almacen.set(k, structuredClone(v)); },
    borrarPrefijo: async (p) => { for (const k of [...almacen.keys()]) if (k.startsWith(p)) almacen.delete(k); },
    leerPrefijo: async (p) => new Map([...almacen].filter(([k]) => k.startsWith(p)).map(([k, v]) => [k, structuredClone(v)])) as any,
    ahora: () => reloj,
    aleatorio: (n) => new Uint8Array(n).fill(7),
  };
  const motor = new Motor(entorno, { esperaMs: 1000, cartaMs: 1000, finMs: 1000, catalogo });
  return {
    motor,
    almacen,
    async entra(token: string, origen?: Origen) {
      const c = new ConexionFalsa();
      conexiones.push(c);
      await motor.conectar(c, token, undefined, origen);
      return c;
    },
    // Como en Cloudflare, una alarma que suena deja de estar programada hasta que se pida otra.
    async tic() { reloj += 1000; alarma = false; await motor.alarma(); },
    sale(c: ConexionFalsa) { conexiones.splice(conexiones.indexOf(c), 1); },
    get alarma() { return alarma; },
  };
}

const TOKEN_A = 'a'.repeat(32);
const TOKEN_B = 'b'.repeat(32);

test('al entrar, el jugador recibe su tabla y la huella de la baraja', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN_A);
  const e = c.ultimo(T.ESTADO);
  assert.equal(e.fase, FASE.ESPERA);
  assert.equal(e.tabla.length, 16);
  assert.equal(aHex(e.huella), aHex(sha256(new Uint8Array(32).fill(7))));
  assert.equal(e.semilla, null, 'la semilla no se revela antes del final');
});

test('la sala canta toda la baraja en orden, termina y revela la semilla', async () => {
  const sala = crearSala();
  const c = await sala.entra(TOKEN_A);
  for (let i = 0; i < 17; i++) await sala.tic();
  const cartas = c.recibidos.filter((m) => m.tipo === T.CARTA).map((m) => m.carta);
  assert.deepEqual(cartas, barajar(new Uint8Array(32).fill(7), 16));
  const fin = c.ultimo(T.FIN);
  assert.equal(aHex(fin.semilla), '07'.repeat(32));
});

test('un reclamo con la figura completa gana; uno incompleto no', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  const b = await sala.entra(TOKEN_B);
  const tablaA = a.ultimo(T.ESTADO).tabla;
  const figura = a.ultimo(T.ESTADO).figura;

  // Se cantan cartas hasta que A puede completar la figura.
  let cantadas: number[] = [];
  let posible = 0;
  while (true) {
    await sala.tic();
    const carta = a.ultimo(T.CARTA);
    if (!carta) continue;
    if (cantadas.length === 0) {
      // B grita con la primera carta, mucho antes de que su carta esté llena.
      await sala.motor.mensaje(b, codificarLoteria(a.ultimo(T.ESTADO).ronda, 0xffff));
      assert.equal(b.ultimo(T.RESULTADO).motivo, MOTIVO.DESCALIFICADO, 'gritar sin carta llena es falsa lotería');
    }
    cantadas.push(carta.carta);
    const m = mascaraCantadas(tablaA, cantadas);
    const patron = FIGURAS[figura].patrones.find((p: number) => (m & p) === p);
    if (patron) { posible = patron; break; }
  }
  const ronda = a.ultimo(T.ESTADO).ronda;


  await sala.motor.mensaje(a, codificarLoteria(ronda, posible));
  const r = a.ultimo(T.RESULTADO);
  assert.equal(r.ok, true);
  assert.equal(r.lugar, 1);

  await sala.motor.mensaje(a, codificarLoteria(ronda, posible));
  assert.equal(a.ultimo(T.RESULTADO).motivo, MOTIVO.YA_GANASTE);
});

test('gritar antes de que salgan las 16 cartas es falsa lotería, aunque tenga los 16 frijoles', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  await sala.entra(TOKEN_B); // sigue en juego, así que la ronda continúa
  await sala.tic(); // empieza a cantar: una carta
  const ronda = a.ultimo(T.ESTADO).ronda;
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  assert.equal(a.ultimo(T.RESULTADO).motivo, MOTIVO.DESCALIFICADO);
  for (let i = 0; i < 15; i++) await sala.tic(); // ya salieron las 16
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  assert.equal(a.ultimo(T.RESULTADO).motivo, MOTIVO.DESCALIFICADO, 'queda fuera el resto de la ronda');
});

test('una conexión que vuelve recupera su lugar de ganador', async () => {
  const sala = crearSala();
  // Los ganadores viven en lotes; la primera ronda es la 1. Simula que el objeto durmió con un ganador guardado.
  sala.almacen.set('ganadores:1:0000', { [TOKEN_A]: 3 });
  const a = await sala.entra(TOKEN_A);
  assert.equal(a.ultimo(T.ESTADO).ronda, 1);
  const otra = await sala.entra(TOKEN_A);
  assert.equal(otra.ultimo(T.ESTADO).lugar, 3);
});

test('pura llena: con 54 cartas nadie gana hasta que salen sus 16', async () => {
  const sala = crearSala(54);
  const a = await sala.entra(TOKEN_A);
  const tabla: number[] = a.ultimo(T.ESTADO).tabla;
  const ronda = a.ultimo(T.ESTADO).ronda;
  const cantadas: number[] = [];
  let reclamosFallidos = 0;
  while (true) {
    await sala.tic();
    const carta = a.ultimo(T.CARTA);
    if (!carta || carta.indice === cantadas.length) continue;
    cantadas.push(carta.carta);
    const m = mascaraCantadas(tabla, cantadas);
    if (m !== 0xffff) { reclamosFallidos += 1; continue; } // nadie grita con la carta incompleta
    await sala.motor.mensaje(a, codificarLoteria(ronda, m));
    const r = a.ultimo(T.RESULTADO);
    assert.equal(r.ok, true);
    assert.ok(tabla.every((c) => cantadas.includes(c)));
    break;
  }
  assert.ok(reclamosFallidos >= 15, 'hacen falta al menos 16 cartas para llenar');
});

test('después de la última carta hay tiempo de gracia para gritar', async () => {
  const programadas: number[] = [];
  const almacen = new Map<string, unknown>();
  let alarma = false;
  const conexion = new ConexionFalsa();
  const motor = new Motor({
    conexiones: () => [conexion],
    programarAlarma: async (ms) => { programadas.push(ms); alarma = true; },
    hayAlarma: async () => alarma,
    leer: async (k) => structuredClone(almacen.get(k)) as any,
    escribir: async (k, v) => { almacen.set(k, structuredClone(v)); },
    borrarPrefijo: async () => {},
    leerPrefijo: async () => new Map(),
    ahora: () => 0,
    aleatorio: (n) => new Uint8Array(n).fill(3),
  }, { esperaMs: 1000, cartaMs: 1000, finMs: 1000, catalogo: 16, graciaMs: 9000, alargarPorVoz: false });
  await motor.conectar(conexion, TOKEN_A);
  for (let i = 0; i < 16; i++) await motor.alarma();
  const cartas = conexion.recibidos.filter((m) => m.tipo === T.CARTA);
  assert.equal(cartas.length, 16);
  assert.equal(programadas[programadas.length - 1], 9000, 'la última carta deja 9 s');
  assert.equal(cartas[15].msSiguiente, 9000);
  assert.equal(cartas[14].msSiguiente, 1000);
  const ronda = conexion.ultimo(T.ESTADO).ronda;
  const tabla = conexion.ultimo(T.ESTADO).tabla;
  await motor.mensaje(conexion, codificarLoteria(ronda, mascaraCantadas(tabla, cartas.map((c) => c.carta))));
  assert.equal(conexion.ultimo(T.RESULTADO).ok, true, 'todavía se puede ganar durante la gracia');
});

test('cada carta dura lo que el gritón tarda en cantarla, nunca menos que el ritmo', async () => {
  const { msDeCarta } = await import('../public/js/voz-logica.js');
  const { indiceGrito } = await import('../public/js/versos.js');
  const programadas: number[] = [];
  const almacen = new Map<string, unknown>();
  let alarma = false;
  const conexion = new ConexionFalsa();
  const motor = new Motor({
    conexiones: () => [conexion],
    programarAlarma: async (ms) => { programadas.push(ms); alarma = true; },
    hayAlarma: async () => alarma,
    leer: async (k) => structuredClone(almacen.get(k)) as any,
    escribir: async (k, v) => { almacen.set(k, structuredClone(v)); },
    borrarPrefijo: async () => {},
    leerPrefijo: async () => new Map(),
    ahora: () => 0,
    aleatorio: (n) => new Uint8Array(n).fill(5),
  }, { esperaMs: 1000, cartaMs: 6000, finMs: 1000, catalogo: 54, graciaMs: 10000 });
  await motor.conectar(conexion, TOKEN_A);
  for (let i = 0; i < 54; i++) await motor.alarma();
  const huella = conexion.ultimo(T.ESTADO).huella;
  const cartas = conexion.recibidos.filter((m) => m.tipo === T.CARTA);
  assert.equal(cartas.length, 54);
  let alargadas = 0;
  for (const c of cartas) {
    const esperado = msDeCarta({ carta: c.carta, indice: c.indice, catalogo: 54, ronda: c.ronda, indiceGrito: indiceGrito(c.carta, huella), ritmoMs: 6000 });
    const minimo = c.indice === 54 ? Math.max(10000, esperado) : esperado;
    assert.ok(c.msSiguiente >= minimo && c.msSiguiente < minimo + 200, `${c.indice}: ${c.msSiguiente} para ${minimo}`);
    assert.ok(c.msSiguiente >= 6000);
    if (c.msSiguiente > 6000 && c.indice < 54) alargadas += 1;
  }
  assert.ok(alargadas > 0, 'alguna carta con frase larga se alarga');
});

test('si todos los jugadores gritan en falso, la ronda cierra y la siguiente empieza ya', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  const b = await sala.entra(TOKEN_B);
  await sala.tic();
  const ronda = a.ultimo(T.ESTADO).ronda;
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  assert.equal(a.ultimo(T.FIN), undefined, 'B todavía puede ganar');
  await sala.motor.mensaje(b, codificarLoteria(ronda, 0xffff));
  const fin = b.ultimo(T.FIN);
  assert.ok(fin, 'ya nadie puede ganar: la ronda cierra');
  assert.equal(fin.msSiguiente, 0, 'sin la pantalla final de 12 segundos');
  await sala.tic();
  const nueva = b.ultimo(T.ESTADO);
  assert.equal(nueva.ronda, ronda + 1);
  assert.equal(nueva.fase, FASE.ESPERA, 'la siguiente arranca con su cuenta regresiva');
  assert.equal(nueva.descalificado, false);
});

test('si se van los que podían ganar y solo quedan descalificados, la ronda cierra en el siguiente paso', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  const b = await sala.entra(TOKEN_B);
  await sala.tic();
  const ronda = a.ultimo(T.ESTADO).ronda;
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  sala.sale(b);
  await sala.tic();
  assert.equal(a.ultimo(T.FIN).msSiguiente, 0);
});

test('con un ganador, los demás descalificados no cierran la ronda antes', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  const b = await sala.entra(TOKEN_B);
  const ronda = a.ultimo(T.ESTADO).ronda;
  for (let i = 0; i < 16; i++) await sala.tic(); // salieron las 16 del catálogo de prueba
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  assert.equal(a.ultimo(T.RESULTADO).ok, true);
  sala.sale(b);
  await sala.tic();
  assert.notEqual(a.ultimo(T.FIN)?.msSiguiente, 0, 'cierra como siempre, con su pantalla final');
});

test('sin nadie conectado la sala se pausa, y al volver alguien empieza una cuenta nueva', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A);
  const ronda = a.ultimo(T.ESTADO).ronda;
  sala.sale(a);
  await sala.tic();
  await sala.tic();
  assert.equal(a.recibidos.filter((m) => m.tipo === T.CARTA).length, 0, 'no se canta para nadie');
  assert.equal(sala.alarma, false, 'la sala duerme: no programa otra alarma');
  const b = await sala.entra(TOKEN_B);
  const e = b.ultimo(T.ESTADO);
  assert.equal(e.fase, FASE.ESPERA);
  assert.ok(e.msSiguiente > 0, 'con su cuenta regresiva');
  assert.ok(e.ronda >= ronda);
});

const TOKEN_C = 'c'.repeat(32);
const ANA = codigoDeApodo('Tortilla Risueña 482')!;
const LUIS = codigoDeApodo('Nopal Valiente 123')!;
const JALISCO = estadoDe('MX', 'JAL');

test('al final, todos reciben los primeros ganadores con su apodo y cuántos hubo por estado', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A, { apodo: ANA, estado: JALISCO });
  const b = await sala.entra(TOKEN_B, { apodo: LUIS, estado: 0 });
  const mira = await sala.entra(TOKEN_C);
  const ronda = a.ultimo(T.ESTADO).ronda;
  for (let i = 0; i < 16; i++) await sala.tic();
  await sala.motor.mensaje(b, codificarLoteria(ronda, 0xffff));
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  for (let i = 0; i < 3 && !mira.ultimo(T.FIN); i++) await sala.tic();
  const g = mira.ultimo(T.GANADORES);
  assert.ok(g, 'llega con el fin de la ronda');
  assert.equal(g.total, 2);
  assert.deepEqual(g.lista.map((x: any) => [x.lugar, apodoDeCodigo(x.apodo), x.estado]), [[1, 'Nopal Valiente 123', 0], [2, 'Tortilla Risueña 482', JALISCO]]);
  assert.equal(g.porEstado.length, 33);
  // Con 3 jugadores gana solo el primero (el 10%, al menos uno): el mapa cuenta a los que ganan.
  assert.equal(g.porEstado[0], 1, 'el de fuera de México cuenta en la casilla 0');
  assert.equal(g.porEstado[JALISCO], 0, 'el segundo lugar llenó su carta, pero no entra en el cupo');
  // Quien llega con la ronda terminada también los ve.
  const tarde = await sala.entra('d'.repeat(32));
  assert.equal(tarde.ultimo(T.GANADORES).total, 2);
});

test('un apodo que no sale de las listas no se muestra, y cambiar de apodo actualiza la lista', async () => {
  const sala = crearSala();
  const a = await sala.entra(TOKEN_A, { apodo: 0x7fffffff });
  const ronda = a.ultimo(T.ESTADO).ronda;
  for (let i = 0; i < 16; i++) await sala.tic();
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  await sala.motor.mensaje(a, codificarApodo(LUIS));
  await sala.motor.mensaje(a, codificarApodo(12345)); // inválido: se ignora
  for (let i = 0; i < 3 && !a.ultimo(T.FIN); i++) await sala.tic();
  assert.equal(apodoDeCodigo(a.ultimo(T.GANADORES).lista[0].apodo), 'Nopal Valiente 123');
});

test('los ganadores guardados con el formato anterior se leen sin apodo', async () => {
  const sala = crearSala();
  sala.almacen.set('ganadores:1:0000', { [TOKEN_A]: 1 });
  const a = await sala.entra(TOKEN_A);
  for (let i = 0; i < 18 && !a.ultimo(T.FIN); i++) await sala.tic();
  const g = a.ultimo(T.GANADORES);
  assert.equal(g.lista[0].apodo, SIN_APODO);
  assert.equal(g.porEstado[0], 1);
});

test('el apodo y el estado se leen de la URL y de Cloudflare', () => {
  const url = new URL(`https://loteria.test/ws?t=${TOKEN_A}&a=${ANA}`);
  assert.deepEqual(origenDe(url, 'MX', 'JAL'), { apodo: ANA, estado: JALISCO, estadoElegido: undefined });
  assert.deepEqual(origenDe(url, 'US', 'TX'), { apodo: ANA, estado: 0, estadoElegido: undefined });
  assert.equal(origenDe(new URL(`${url}&e=${JALISCO}`), 'MX', 'CMX').estadoElegido, JALISCO);
  assert.equal(origenDe(new URL(`${url}&e=99`), 'MX', 'CMX').estadoElegido, undefined);
  assert.equal(origenDe(new URL('https://loteria.test/ws'), 'MX', 'CMX').apodo, undefined);
});

test('el estado que elige el jugador gana sobre el de Cloudflare y cuenta para el mapa', async () => {
  const sala = crearSala();
  const CDMX = estadoDe('MX', 'CMX');
  const a = await sala.entra(TOKEN_A, { apodo: ANA, estado: CDMX });
  assert.deepEqual([a.ultimo(T.TU_ESTADO).estado, a.ultimo(T.TU_ESTADO).elegido], [CDMX, false]);
  await sala.motor.mensaje(a, codificarMiEstado(JALISCO));
  assert.deepEqual([a.ultimo(T.TU_ESTADO).estado, a.ultimo(T.TU_ESTADO).elegido], [JALISCO, true]);
  await sala.motor.mensaje(a, codificarMiEstado(77)); // fuera de rango: se ignora
  const ronda = a.ultimo(T.ESTADO).ronda;
  for (let i = 0; i < 16; i++) await sala.tic();
  await sala.motor.mensaje(a, codificarLoteria(ronda, 0xffff));
  for (let i = 0; i < 3 && !a.ultimo(T.FIN); i++) await sala.tic();
  const g = a.ultimo(T.GANADORES);
  assert.equal(g.lista[0].estado, JALISCO);
  assert.equal(g.porEstado[JALISCO], 1);
  assert.equal(g.porEstado[CDMX], 0);
  // Al conectar con la elección guardada, la sala ya cuenta con ella.
  const otra = await sala.entra(TOKEN_B, { estado: CDMX, estadoElegido: 0 });
  assert.deepEqual([otra.ultimo(T.TU_ESTADO).estado, otra.ultimo(T.TU_ESTADO).elegido], [0, true]);
});

test('el cupo de ganadores es el 10% de los jugadores al cantar la primera carta, al menos uno', async () => {
  assert.equal(cupoDeGanadores(1), 1);
  assert.equal(cupoDeGanadores(2), 1);
  assert.equal(cupoDeGanadores(10), 1);
  assert.equal(cupoDeGanadores(11), 2);
  assert.equal(cupoDeGanadores(500), 50);
  const sala = crearSala();
  const jugadores = [];
  for (let i = 0; i < 12; i++) jugadores.push(await sala.entra(String(i).padStart(32, '0')));
  const ronda = jugadores[0].ultimo(T.ESTADO).ronda;
  assert.equal(jugadores[0].ultimo(T.CUPO), undefined, 'en la espera todavía no hay cupo');
  await sala.tic();
  assert.deepEqual(jugadores[0].ultimo(T.CUPO), { tipo: T.CUPO, ronda, cupo: 2 }, '12 jugadores: ganan 2');
  // Quien entra a mirar a media ronda no cambia el cupo, pero lo recibe.
  const tarde = await sala.entra('t'.repeat(32));
  assert.equal(tarde.ultimo(T.CUPO).cupo, 2);
  for (let i = 0; i < 9; i++) await sala.tic();
  assert.equal(tarde.ultimo(T.CUPO).cupo, 2);
});
