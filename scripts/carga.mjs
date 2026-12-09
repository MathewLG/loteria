// Prueba de carga: N jugadores simulados contra una sala.
//
// Uso:
//   node scripts/carga.mjs 5000 --escenario=entrada --salida=carga.json
//   node scripts/carga.mjs 2000 --escenario=reconexion --url=wss://loteria.example.workers.dev/ws
//
// Opciones:
//   --url=ws://localhost:8787/ws   dirección de la sala
//   --escenario=entrada            entrada (repartida en 30 s), reconexion o cupo
//   --procesos=N                   procesos hijos (por defecto uno por cada 1,000 clientes)
//   --entrada-s=30                 segundos para repartir las entradas
//   --duracion-s=600               tope de tiempo total
//   --pid=1234                     PID del servidor local para medir CPU y memoria
//   --salida=archivo.json          guarda el reporte completo
//   --tramposos=0.05               fracción de clientes que grita ¡Lotería! en falso (quedan descalificados)
//   --sondeos=20                   por proceso, cuántas conexiones fallidas se vuelven a pedir por HTTP
//                                  para leer el código de respuesta (cada sondeo gasta una solicitud)
//
// Mide dos cosas:
// - Dispersión: para cada carta, la última llegada menos la primera entre todos los clientes.
//   No depende de relojes: todos los clientes corren en la misma máquina.
// - Latencia de punta a punta: los clientes conectan con reloj=1 y la sala les manda, después de
//   cada carta, la hora a la que la cantó (mensaje RELOJ). Latencia = llegada de la carta menos
//   esa hora. Compara dos relojes distintos: incluye el desfase entre esta máquina y Cloudflare,
//   que con NTP suele ser de unos milisegundos. Contra una sala local ese desfase es cero.

import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOTIVO, T, decodificar, codificarLoteria, mascaraCantadas } from '../public/js/protocolo.js';
import { aHex } from '../public/js/baraja.js';

const ahora = () => performance.timeOrigin + performance.now();

// ---- Lectura de mensajes: el formato de ESTADO puede cambiar; solo se toca aquí ----
function leerEstado(m) {
  return {
    ronda: m.ronda,
    fase: m.fase,
    catalogo: m.catalogo,
    tabla: m.tabla,
    cantadas: m.cantadas,
    lugar: m.lugar ?? 0,
    // Pase firmado por la sala: al reconectar evita entrar como espectador.
    carta: m.numeroCarta ?? 0,
    pase: m.pase ? { ronda: m.ronda, carta: m.numeroCarta ?? 0, hex: aHex(m.pase) } : null,
  };
}

function opciones(argv) {
  const o = { n: 500, url: 'ws://localhost:8787/ws', escenario: 'entrada', entradaS: 30, duracionS: 600, procesos: 0, salida: '', pid: 0, tramposos: 0, sondeos: 20 };
  for (const a of argv) {
    if (/^\d+$/.test(a)) o.n = Number(a);
    const [k, v] = a.replace(/^--/, '').split('=');
    if (k === 'url') o.url = v;
    if (k === 'escenario') o.escenario = v;
    if (k === 'entrada-s') o.entradaS = Number(v);
    if (k === 'duracion-s') o.duracionS = Number(v);
    if (k === 'procesos') o.procesos = Number(v);
    if (k === 'salida') o.salida = v;
    if (k === 'pid') o.pid = Number(v);
    if (k === 'tramposos') o.tramposos = Math.min(1, Math.max(0, Number(v) || 0));
    if (k === 'sondeos') o.sondeos = Math.max(0, Number(v) || 0);
  }
  if (!['entrada', 'reconexion', 'cupo'].includes(o.escenario)) throw new Error(`Escenario desconocido: ${o.escenario}`);
  if (!o.procesos) o.procesos = Math.max(1, Math.ceil(o.n / 1000));
  return o;
}

const percentil = (valores, p) => {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  return Math.round(v[Math.min(v.length - 1, Math.floor((p / 100) * v.length))] * 10) / 10;
};

// =====================================================================
// Proceso hijo: maneja un grupo de clientes
// =====================================================================
function hijo() {
  const { url, inicio, cuantos, escenario, entradaS, tramposos = 0, sondeos = 0, t0 } = JSON.parse(process.env.CARGA_CONFIG);
  const llegadas = {}; // "ronda:indice" -> [tiempos]
  const reclamos = []; // ms de LOTERIA a RESULTADO
  const latencias = []; // ms de la hora de la sala (RELOJ) a la llegada de la carta, en la ronda medida
  const cont = { conexiones: 0, fallidas: 0, desconexiones: 0, enviados: 0, ganadores: 0, rechazos: {} };
  let conectadosEn = Infinity; // lo avisa el padre
  let objetivo = 0; // ronda medida
  const primeraCarta = {}; // ronda -> tiempo
  const clientes = [];
  // Cada conexión que no llegó a abrir: cuándo (segundos desde el inicio) y por qué.
  const fallas = [];
  let sondeosHechos = 0;

  /**
   * Un WebSocket que falla al abrir no deja ver la respuesta HTTP. Para saber si fue la sala
   * (503 de cupo o de cuota), Cloudflare (429, 5xx) o la red, se pide la misma dirección con
   * fetch: la sala responde 204 si hubiera admitido y 503 con su razón si no.
   */
  async function sondear(direccion) {
    try {
      const r = await fetch(direccion.replace(/^ws/, 'http'), { signal: AbortSignal.timeout(10000) });
      let razon = '';
      if (r.status === 503) {
        try { razon = (await r.json()).razon ?? ''; } catch { /* sin cuerpo JSON */ }
      }
      return `http ${r.status}${razon ? ` ${razon}` : ''}`;
    } catch (e) {
      return `red ${e.cause?.code ?? e.name}`;
    }
  }

  function anotarFalla(c, direccion, motivo) {
    if (c.fallaAnotada) return;
    c.fallaAnotada = true;
    const falla = { s: Math.round((Date.now() - t0) / 100) / 10, motivo, sondeo: null };
    fallas.push(falla);
    if (sondeosHechos < sondeos) {
      sondeosHechos += 1;
      falla.sondeo = 'pendiente';
      sondear(direccion).then((r) => { falla.sondeo = r; });
    }
  }

  function crear(i) {
    const token = aHex(crypto.getRandomValues(new Uint8Array(16)));
    const c = { i, token, ws: null, e: null, cantadas: [], marcadas: 0, gritado: false, envio: 0, reconecta: i % 2 === 0, reconectado: false, vivo: false, tramposo: Math.random() < tramposos };
    clientes.push(c);
    conectar(c);
  }

  function conectar(c) {
    let ws;
    const p = c.e?.pase;
    const direccion = `${url}?t=${c.token}&c=${c.e?.carta ?? 0}&reloj=1${p ? `&r=${p.ronda}&p=${p.hex}` : ''}`;
    c.fallaAnotada = false;
    c.abrio = false;
    try {
      ws = new WebSocket(direccion);
    } catch (e) {
      cont.fallidas += 1;
      anotarFalla(c, direccion, `constructor ${e.name}`);
      return;
    }
    ws.binaryType = 'arraybuffer';
    c.ws = ws;
    ws.addEventListener('open', () => { cont.conexiones += 1; c.vivo = true; c.abrio = true; });
    ws.addEventListener('error', (ev) => {
      if (c.abrio) return;
      if (!c.fallaAnotada) cont.fallidas += 1;
      const causa = ev.error?.cause?.code ?? ev.error?.code ?? ev.message ?? 'error';
      anotarFalla(c, direccion, `error ${String(causa).slice(0, 80)}`);
    });
    ws.addEventListener('close', (ev) => {
      // Cerró sin abrir y sin evento de error: también es una conexión fallida.
      if (!c.abrio && !c.fallaAnotada && !c.cerrandoAPropósito) {
        cont.fallidas += 1;
        anotarFalla(c, direccion, `cierre ${ev.code}${ev.reason ? ` ${ev.reason}` : ''}`);
      }
      if (c.vivo && !c.cerrandoAPropósito) cont.desconexiones += 1;
      c.cerrandoAPropósito = false;
      c.vivo = false;
    });
    ws.addEventListener('message', (ev) => manejar(c, decodificar(ev.data)));
  }

  function manejar(c, m) {
    if (!m) return;
    const t = ahora();
    if (m.tipo === T.ESTADO) {
      c.e = leerEstado(m);
      c.cantadas = [...c.e.cantadas];
      c.marcadas = mascaraCantadas(c.e.tabla, c.cantadas);
      c.gritado = c.e.lugar > 0;
    } else if (m.tipo === T.CARTA) {
      if (!c.e || m.ronda !== c.e.ronda) return;
      const clave = `${m.ronda}:${m.indice}`;
      (llegadas[clave] ??= []).push(t);
      c.llegoCarta = { indice: m.indice, t };
      if (m.indice === 1 && !primeraCarta[m.ronda]) {
        primeraCarta[m.ronda] = t;
        if (!objetivo && t > conectadosEn) {
          objetivo = m.ronda;
          process.send({ tipo: 'objetivo', ronda: m.ronda });
        }
      }
      c.cantadas.push(m.carta);
      c.marcadas = mascaraCantadas(c.e.tabla, c.cantadas);
      if (escenario === 'reconexion' && m.ronda === objetivo && c.reconecta && !c.reconectado && m.indice === Math.floor(c.e.catalogo / 2)) {
        c.reconectado = true;
        c.cerrandoAPropósito = true;
        c.ws.close();
        setTimeout(() => conectar(c), Math.random() * 3000);
        return;
      }
      // Un tramposo grita en falso a media ronda, con frijoles en las 16 casillas: la sala lo descalifica.
      const gritaEnFalso = c.tramposo && !c.gritado && m.indice === Math.floor(c.e.catalogo / 3) && c.marcadas !== 0xffff;
      if (gritaEnFalso) c.marcadas = 0xffff;
      if (!c.gritado && (gritaEnFalso || c.marcadas === 0xffff)) {
        c.gritado = true;
        // Reflejos humanos: tarda entre 0.3 y 2.5 s en gritar.
        setTimeout(() => {
          if (!c.vivo || c.ws.readyState !== WebSocket.OPEN) return;
          c.envio = ahora();
          c.envioRonda = c.e.ronda;
          c.ws.send(codificarLoteria(c.e.ronda, c.marcadas));
          if (c.e.ronda === objetivo) cont.enviados += 1;
        }, 300 + Math.random() * 2200);
      }
    } else if (m.tipo === T.RELOJ) {
      if (m.ronda === objetivo && c.llegoCarta?.indice === m.indice) latencias.push(c.llegoCarta.t - m.ms);
    } else if (m.tipo === T.RESULTADO) {
      const medida = c.envioRonda === objetivo;
      if (c.envio && medida) reclamos.push(t - c.envio);
      c.envio = 0;
      if (!medida) return;
      if (m.ok) cont.ganadores += 1;
      else cont.rechazos[m.motivo] = (cont.rechazos[m.motivo] ?? 0) + 1;
    } else if (m.tipo === T.FIN) {
      if (m.ronda === objetivo) process.send({ tipo: 'fin', ronda: m.ronda, ganadores: m.ganadores });
    }
  }

  process.on('message', (msg) => {
    if (msg.tipo === 'conectados') conectadosEn = msg.t;
    if (msg.tipo === 'objetivo' && !objetivo) objetivo = msg.ronda;
    if (msg.tipo === 'terminar') {
      const mias = {};
      for (const [clave, ts] of Object.entries(llegadas)) if (clave.startsWith(`${objetivo}:`)) mias[clave] = ts;
      process.send({ tipo: 'resultado', llegadas: mias, reclamos, latencias, cont, fallas, vivos: clientes.filter((c) => c.vivo).length });
      for (const c of clientes) { c.cerrandoAPropósito = true; try { c.ws?.close(); } catch { /* ya cerrada */ } }
      setTimeout(() => process.exit(0), 500);
    }
  });

  // Reparto de entradas en el tiempo según el escenario.
  const ventana = escenario === 'cupo' ? 2000 : entradaS * 1000;
  for (let k = 0; k < cuantos; k++) {
    const retraso = escenario === 'cupo' ? (k / cuantos) * ventana : Math.random() * ventana;
    setTimeout(() => {
      crear(inicio + k);
      if (clientes.length === cuantos) setTimeout(() => process.send({ tipo: 'listo' }), 1500);
    }, retraso);
  }
}

// =====================================================================
// Proceso padre: reparte, coordina y agrega
// =====================================================================
function cpuServidor(pid) {
  try {
    const campos = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    const ticks = Number(campos[11]) + Number(campos[12]);
    const rss = Number(readFileSync(`/proc/${pid}/statm`, 'utf8').split(' ')[1]) * 4096;
    return { ticks, rss };
  } catch {
    return null;
  }
}

async function padre() {
  const o = opciones(process.argv.slice(2));
  console.log(`Carga: ${o.n} clientes, escenario ${o.escenario}, ${o.procesos} procesos, ${Math.round(o.tramposos * 100)}% tramposos, contra ${o.url}`);
  const inicioPrueba = ahora();
  const hijos = [];
  const porHijo = Math.ceil(o.n / o.procesos);
  let listos = 0;
  let objetivo = 0;
  let finObjetivo = null;
  let resolverFin;
  const terminado = new Promise((r) => { resolverFin = r; });
  const muestrasCpu = [];
  const cpu0 = o.pid ? cpuServidor(o.pid) : null;
  const relojCpu = o.pid ? setInterval(() => { const m = cpuServidor(o.pid); if (m) muestrasCpu.push({ t: ahora(), ...m }); }, 1000) : null;

  for (let h = 0; h < o.procesos; h++) {
    const cuantos = Math.min(porHijo, o.n - h * porHijo);
    if (cuantos <= 0) break;
    const proceso = fork(fileURLToPath(import.meta.url), [], {
      env: { ...process.env, CARGA_ROL: 'hijo', CARGA_CONFIG: JSON.stringify({ url: o.url, inicio: h * porHijo, cuantos, escenario: o.escenario, entradaS: o.entradaS, tramposos: o.tramposos, sondeos: o.sondeos, t0: Date.now() }) },
    });
    hijos.push(proceso);
    proceso.on('message', (msg) => {
      if (msg.tipo === 'listo') {
        listos += 1;
        if (listos === hijos.length) {
          const t = ahora();
          console.log(`Todos los clientes lanzados en ${((t - inicioPrueba) / 1000).toFixed(1)} s. Se mide la siguiente ronda completa.`);
          for (const p of hijos) p.send({ tipo: 'conectados', t });
        }
      }
      if (msg.tipo === 'objetivo' && !objetivo) {
        objetivo = msg.ronda;
        console.log(`Ronda medida: ${objetivo}`);
        for (const p of hijos) p.send({ tipo: 'objetivo', ronda: objetivo });
      }
      if (msg.tipo === 'fin' && !finObjetivo) {
        finObjetivo = msg;
        resolverFin();
      }
    });
  }

  const tope = setTimeout(() => { console.log('Se alcanzó el tope de tiempo.'); resolverFin(); }, o.duracionS * 1000);
  await terminado;
  clearTimeout(tope);
  // Unos segundos más para recoger las respuestas a reclamos enviados al final.
  await new Promise((r) => setTimeout(r, 3000));
  if (relojCpu) clearInterval(relojCpu);

  const resultados = await Promise.all(hijos.map((p) => new Promise((r) => {
    p.on('message', (msg) => { if (msg.tipo === 'resultado') r(msg); });
    p.send({ tipo: 'terminar' });
  })));

  // ---- Agregar ----
  const llegadas = {};
  const reclamos = [];
  const latencias = [];
  const cont = { conexiones: 0, fallidas: 0, desconexiones: 0, enviados: 0, ganadores: 0, rechazos: {}, vivos: 0 };
  for (const r of resultados) {
    for (const [clave, ts] of Object.entries(r.llegadas)) (llegadas[clave] ??= []).push(...ts);
    reclamos.push(...r.reclamos);
    for (const l of r.latencias) latencias.push(l);
    for (const k of ['conexiones', 'fallidas', 'desconexiones', 'enviados', 'ganadores']) cont[k] += r.cont[k];
    for (const [m, n] of Object.entries(r.cont.rechazos)) cont.rechazos[m] = (cont.rechazos[m] ?? 0) + n;
    cont.vivos += r.vivos;
  }
  const dispersiones = [];
  const retrasos = [];
  const recibidasPorCarta = [];
  for (const ts of Object.values(llegadas)) {
    const min = Math.min(...ts);
    dispersiones.push(Math.max(...ts) - min);
    for (const t of ts) retrasos.push(t - min);
    recibidasPorCarta.push(ts.length);
  }
  const cartas = Object.keys(llegadas).length;

  // Fallas: por motivo, por respuesta del sondeo y por tramo de 5 s, para ver si se juntan
  // en el pico de entrada (límite de conexiones nuevas) o se reparten (red o cliente).
  const todasFallas = resultados.flatMap((r) => r.fallas);
  const contar = (xs) => Object.fromEntries(Object.entries(xs.reduce((a, x) => { a[x] = (a[x] ?? 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]));
  const fallas = {
    porMotivo: contar(todasFallas.map((f) => f.motivo)),
    sondeos: contar(todasFallas.filter((f) => f.sondeo).map((f) => f.sondeo)),
    porTramoDe5s: contar(todasFallas.map((f) => `${Math.floor(f.s / 5) * 5}-${Math.floor(f.s / 5) * 5 + 5} s`)),
    primeraS: todasFallas.length ? Math.min(...todasFallas.map((f) => f.s)) : null,
    ultimaS: todasFallas.length ? Math.max(...todasFallas.map((f) => f.s)) : null,
  };
  const nombreMotivo = Object.fromEntries(Object.entries(MOTIVO).map(([k, v]) => [v, k]));
  cont.rechazos = Object.fromEntries(Object.entries(cont.rechazos).map(([m, n]) => [nombreMotivo[m] ?? m, n]));

  // Cuota de Cloudflare: cada conexión WebSocket cuenta 1 solicitud; los mensajes entrantes 1 por cada 20;
  // los salientes son gratis. Cada alarma del Durable Object también cuenta 1 (una por carta, más espera y fin).
  const alarmasPorRonda = cartas + 2;
  const reconexiones = o.escenario === 'reconexion' ? Math.max(0, cont.conexiones - o.n) : 0;
  const porRondaEstable = alarmasPorRonda + Math.ceil(cont.enviados / 20) + reconexiones;
  const entradaInicial = o.n;
  const cuotaDiaria = 100000;
  const rondasPorDia = porRondaEstable > 0 ? Math.floor((cuotaDiaria - entradaInicial) / porRondaEstable) : null;

  let servidor = null;
  if (cpu0 && muestrasCpu.length) {
    const ultimo = muestrasCpu[muestrasCpu.length - 1];
    const segundos = (ultimo.t - inicioPrueba) / 1000;
    const hz = 100;
    servidor = {
      cpuPromedioPct: Math.round(((ultimo.ticks - cpu0.ticks) / hz / segundos) * 1000) / 10,
      cpuPicoPct: Math.max(...muestrasCpu.slice(1).map((m, i) => ((m.ticks - muestrasCpu[i].ticks) / hz) * 100)).toFixed(1),
      memoriaMaxMB: Math.round(Math.max(...muestrasCpu.map((m) => m.rss)) / 1048576),
    };
  }

  const reporte = {
    fecha: new Date().toISOString(),
    escenario: o.escenario,
    url: o.url,
    clientes: o.n,
    procesos: hijos.length,
    rondaMedida: objetivo || null,
    rondaCompleta: !!finObjetivo,
    conexiones: { exitosas: cont.conexiones, fallidas: cont.fallidas, desconexionesInesperadas: cont.desconexiones, vivasAlFinal: cont.vivos },
    fallas,
    cartas: { cantadasEnLaRonda: cartas, recepcionMinimaPorCarta: recibidasPorCarta.length ? Math.min(...recibidasPorCarta) : 0 },
    dispersionPorCartaMs: { p50: percentil(dispersiones, 50), p95: percentil(dispersiones, 95), p99: percentil(dispersiones, 99), max: dispersiones.length ? Math.round(Math.max(...dispersiones)) : null },
    latenciaDePuntaAPuntaMs: { muestras: latencias.length, p50: percentil(latencias, 50), p95: percentil(latencias, 95), p99: percentil(latencias, 99), nota: 'Llegada de la carta menos la hora de la sala al cantarla. Incluye el desfase entre los relojes de esta máquina y de la sala.' },
    retrasoPorClienteMs: { p50: percentil(retrasos, 50), p95: percentil(retrasos, 95), p99: percentil(retrasos, 99) },
    reclamos: { enviadosEnLaRonda: cont.enviados, ganadores: cont.ganadores, rechazos: cont.rechazos, respuestaMs: { p50: percentil(reclamos, 50), p95: percentil(reclamos, 95), p99: percentil(reclamos, 99) } },
    cuota: { entradaInicial, alarmasPorRonda, mensajesEntrantes: cont.enviados, reconexiones, solicitudesPorRonda: porRondaEstable, rondasPorDia, nota: 'Modelo: conexión WebSocket = 1, entrantes 1 por cada 20, salientes gratis, cada alarma = 1. Cuota gratuita: 100,000 solicitudes diarias.' },
    servidorLocal: servidor,
  };

  console.log('\n=== Resultados ===');
  console.log(`Conexiones: ${cont.conexiones} exitosas, ${cont.fallidas} fallidas, ${cont.desconexiones} desconexiones inesperadas`);
  if (todasFallas.length) {
    console.log(`Fallas por motivo: ${JSON.stringify(fallas.porMotivo)}`);
    console.log(`Sondeo HTTP de las fallas: ${JSON.stringify(fallas.sondeos)}`);
    console.log(`Fallas entre los segundos ${fallas.primeraS} y ${fallas.ultimaS}; por tramo: ${JSON.stringify(fallas.porTramoDe5s)}`);
  }
  console.log(`Ronda ${objetivo || '-'}: ${cartas} cartas; cada carta llegó como mínimo a ${reporte.cartas.recepcionMinimaPorCarta} clientes`);
  console.log(`Dispersión de llegada por carta: p50 ${reporte.dispersionPorCartaMs.p50} ms, p95 ${reporte.dispersionPorCartaMs.p95} ms, p99 ${reporte.dispersionPorCartaMs.p99} ms`);
  if (latencias.length) console.log(`Latencia de punta a punta (sala → cliente): p50 ${reporte.latenciaDePuntaAPuntaMs.p50} ms, p95 ${reporte.latenciaDePuntaAPuntaMs.p95} ms, p99 ${reporte.latenciaDePuntaAPuntaMs.p99} ms, ${latencias.length} muestras`);
  console.log(`Retraso de cada cliente contra el primero: p50 ${reporte.retrasoPorClienteMs.p50} ms, p95 ${reporte.retrasoPorClienteMs.p95} ms, p99 ${reporte.retrasoPorClienteMs.p99} ms`);
  console.log(`Reclamos: ${cont.enviados} enviados, ${cont.ganadores} ganadores; respuesta p50 ${reporte.reclamos.respuestaMs.p50} ms, p95 ${reporte.reclamos.respuestaMs.p95} ms; rechazos ${JSON.stringify(cont.rechazos)}`);
  console.log(`Cuota: ${porRondaEstable} solicitudes por ronda + ${entradaInicial} de entrada; caben ~${rondasPorDia} rondas al día`);
  if (servidor) console.log(`Servidor local: CPU promedio ${servidor.cpuPromedioPct}%, pico ${servidor.cpuPicoPct}%, memoria máx ${servidor.memoriaMaxMB} MB`);
  if (o.salida) {
    writeFileSync(o.salida, JSON.stringify(reporte, null, 2));
    console.log(`Reporte guardado en ${o.salida}`);
  }
  setTimeout(() => process.exit(0), 800);
}

if (process.env.CARGA_ROL === 'hijo') hijo();
else padre();
