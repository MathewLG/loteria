import {
  T, FASE, MOTIVO, decodificar, codificarApodo, codificarElijo, codificarLoteria, codificarMiEstado,
} from './protocolo.js';
import { aHex, igualesBytes } from './baraja.js';
import { NOMBRES, SVG_FRIJOL, svgCarta, svgReverso } from './cartas.js';
import { RACHA_VACIA, SIN_TOQUE, esRepique, registrarToque } from './frijoles.js';
import { gritoPara, indiceGrito } from './versos.js';
import { codigoDeApodo, generarApodo } from './apodos.js';
import { htmlListaGanadores, htmlMapaGanadores } from './ganadores.js';
import { ESTADOS } from './estados.js';
import { agacharMusica, sonar } from './audio.js';
import './menu-audio.js';
import { cantar, decir as hablar } from './voz.js';
import { bienvenida } from './bienvenida.js';
import {
  ENTRADA_S, LINEAS_ESPERA, duracion, gritoDeLoteria, lineaDeEleccion, lineasDeCarta, lineasDeFin,
} from './voz-logica.js';
import './instalar.js';
import { claveDeRonda, verificarRonda } from './verificacion.js';
import { duracionAproximada, gano, msHastaSiguienteRonda, textoBoton, textoCupo, textoResultado } from './estado-ui.js';
import { NUMERO_BOTS, VELOCIDADES, velocidadValida } from './velocidades.js';
import { CREDITO_DOBLAJE } from './creditos.js';

const $ = (id) => document.getElementById(id);
const ui = {
  aviso: $('aviso-conexion'),
  avisoTexto: $('aviso-texto'),
  reintentar: $('boton-reintentar'),
  sinInternet: $('boton-sin-internet'),
  volverSala: $('volver-sala'),
  botonVolverSala: $('boton-volver-sala'),
  botonMenu: $('boton-menu'),
  menu: $('menu-juego'),
  menuCerrar: $('menu-juego-cerrar'),
  menuNota: $('menu-nota'),
  botonHistorial: $('boton-historial'),
  contadorCantadas: $('contador-cantadas'),
  cantorCarta: $('cantor-carta'),
  cantorEtiqueta: $('cantor-etiqueta'),
  cantorNombre: $('cantor-nombre'),
  cantorVerso: $('cantor-verso'),
  barraTiempo: $('barra-tiempo'),
  infoSala: $('info-sala'),
  apodo: $('apodo'),
  botonApodo: $('boton-apodo'),
  anuncio: $('anuncio'),
  cargando: $('tabla-cargando'),
  eleccion: $('eleccion'),
  eleccionOpciones: $('eleccion-opciones'),
  espectador: $('espectador'),
  espectadorCuenta: $('espectador-cuenta'),
  espectadorCartas: $('espectador-cartas'),
  apodoLinea: $('apodo-linea'),
  apodoDesde: $('apodo-desde'),
  apodoPrefijo: $('apodo-prefijo'),
  apodoEstado: $('apodo-estado'),
  compartir: $('compartir'),
  botonCompartir: $('boton-compartir'),
  selectorEstado: $('selector-estado'),
  tabla: $('tabla'),
  pie: $('pie'),
  mensaje: $('mensaje'),
  botonLoteria: $('boton-loteria'),
  fin: $('panel-fin'),
  finTitulo: $('fin-titulo'),
  finResultado: $('fin-resultado'),
  finCredito: $('fin-credito'),
  finVerificacion: $('fin-verificacion'),
  finGanadores: $('fin-ganadores'),
  finSiguiente: $('fin-siguiente'),
  historial: $('historial'),
  historialLista: $('historial-lista'),
  historialVacio: $('historial-vacio'),
  historialCerrar: $('historial-cerrar'),
};

const s = {
  conectado: false,
  // La ronda anterior terminó porque todos gritaron en falso: se avisa durante la espera.
  todosPerdieron: false,
  // Los primeros ganadores y el conteo por estado de la ronda que acaba de terminar.
  ganadoresFin: null,
  // El estado con el que la sala cuenta para el mapa, y si lo eligió el jugador.
  miEstado: 0,
  estadoElegido: false,
  ronda: 0,
  fase: -1,
  figura: 0,
  catalogo: 54,
  tablas: [],
  elegida: 0,
  base: 0,
  eligiendo: false,
  tabla: [],
  espectador: false,
  /** Gritó en falso: queda fuera hasta la siguiente ronda. */
  descalificado: false,
  cantadas: [],
  huella: null,
  semilla: null,
  marcadas: 0,
  lugar: 0,
  /** Cuántos lugares ganan esta ronda (el 10% de los jugadores); 0 mientras la sala no lo dice. */
  cupo: 0,
  /** Tiempo entre cartas que manda la sala (ya alargado por la voz). Decide si se canta la frase. */
  ritmoMs: 6000,
  /** La ronda en la que el gritón ya gritó «¡Lotería!», para no repetirlo. */
  gritoRonda: -1,
  jugadores: 0,
  ganadores: 0,
  limite: 0,
  msEntreCartas: 6000,
  verificacion: null,
  esperandoResultado: false,
};

// ---- Identidad del jugador: token y apodo guardados en este navegador ----

const guardado = {
  leer(clave) { try { return localStorage.getItem(clave); } catch { return null; } },
  escribir(clave, valor) { try { localStorage.setItem(clave, valor); } catch { /* sin almacenamiento */ } },
};

function obtenerToken() {
  let t = guardado.leer('loteria:token');
  if (!/^[0-9a-f]{32}$/.test(t ?? '')) {
    t = aHex(crypto.getRandomValues(new Uint8Array(16)));
    guardado.escribir('loteria:token', t);
  }
  return t;
}
const token = obtenerToken();

let apodo = guardado.leer('loteria:apodo') || generarApodo();
guardado.escribir('loteria:apodo', apodo);
ui.apodo.textContent = apodo;
ui.botonApodo.addEventListener('click', () => {
  apodo = generarApodo();
  guardado.escribir('loteria:apodo', apodo);
  ui.apodo.textContent = apodo;
  // La sala lo usa si ganas; la próxima conexión ya lo lleva en la URL.
  const codigo = codigoDeApodo(apodo);
  if (codigo !== null && ws && ws.readyState === WebSocket.OPEN) ws.send(codificarApodo(codigo));
  anunciar(`Tu nuevo apodo es ${apodo}.`);
});

// Los frijoles sobreviven a recargar la página, pero solo dentro de la misma ronda y tabla.
const claveMarcas = () => `${aHex(s.huella)}:${(s.base + s.elegida) % 1000}`;
function guardarMarcas() {
  guardado.escribir('loteria:marcas', JSON.stringify({ clave: claveMarcas(), marcadas: s.marcadas }));
}
function cargarMarcas() {
  try {
    const g = JSON.parse(guardado.leer('loteria:marcas') ?? 'null');
    if (g && g.clave === claveMarcas()) return g.marcadas & 0xffff;
  } catch { /* nada guardado */ }
  return 0;
}

// La carta (tabla de 16) se conserva entre rondas: el jugador guarda su número de carta
// y la sala se la ofrece primero, ya elegida, en cada ronda nueva.
function cartaPreferida() {
  const n = Number.parseInt(guardado.leer('loteria:carta') ?? '0', 10);
  return Number.isInteger(n) && n >= 0 && n < 1000 ? n : 0;
}
function guardarCartaPreferida(n) {
  if (Number.isInteger(n) && n >= 0 && n < 1000) guardado.escribir('loteria:carta', String(n));
}

// El pase de la ronda lo firma la sala para la carta en juego. Con él, al volver (también tras
// recargar la página) el jugador conserva su carta en lugar de entrar como espectador.
function guardarPase(ronda, carta, pase) {
  // El pase de una partida sin internet no sirve en la sala: no se guarda encima del de la sala.
  if (pase && !salaLocal) guardado.escribir('loteria:pase', JSON.stringify({ ronda, carta, pase: aHex(pase) }));
}
function parametrosDeVuelta() {
  const carta = cartaPreferida();
  let vuelta = `&c=${carta}`;
  const codigo = codigoDeApodo(apodo);
  if (codigo !== null) vuelta += `&a=${codigo}`;
  if (estadoElegido() !== null) vuelta += `&e=${estadoElegido()}`;
  try {
    const g = JSON.parse(guardado.leer('loteria:pase') ?? 'null');
    if (g && Number.isInteger(g.ronda) && g.carta === carta && /^[0-9a-f]{32}$/.test(g.pase)) {
      vuelta += `&r=${g.ronda}&p=${g.pase}`;
    }
  } catch { /* sin pase guardado */ }
  return vuelta;
}

// ---- Conexión ----
// Con internet el juego habla con la sala en Cloudflare. Sin internet, con una sala que corre
// en el teléfono contra jugadores simulados (sala-local.js), que tiene la forma de un WebSocket.

let ws = null;
/** La sala del teléfono mientras se juega sin internet; null con la sala en línea. */
let salaLocal = null;
/** El jugador eligió jugar sin internet en el menú (no llegó ahí porque se cayó la red). */
let localElegido = false;
const CLAVE_MODO = 'loteria:modo';
const CLAVE_VELOCIDAD = 'loteria:velocidad';
const velocidadElegida = () => velocidadValida(guardado.leer(CLAVE_VELOCIDAD));
let abrio = false;
let intentos = 0;
let temporizadorReconexion = 0;
let proximoIntento = 0;

function conectar() {
  clearTimeout(temporizadorReconexion);
  proximoIntento = 0;
  abrio = false;
  const protocolo = location.protocol === 'https:' ? 'wss' : 'ws';
  const direccion = `${protocolo}://${location.host}/ws?t=${token}${parametrosDeVuelta()}`;
  const este = salaLocal ? salaLocal.socket(direccion) : new WebSocket(direccion);
  ws = este;
  este.binaryType = 'arraybuffer';
  // Al cambiar de sala, la conexión anterior se cierra: lo que diga ya no cuenta.
  este.addEventListener('open', () => { if (ws === este) abrio = true; });
  este.addEventListener('message', (evento) => {
    if (ws !== este) return;
    const m = decodificar(evento.data);
    if (m) manejar(m);
  });
  este.addEventListener('close', () => { if (ws === este) alCerrar(); });
}

/**
 * Pasa de la sala en línea a la del teléfono (local = true) o de regreso.
 * elegido: lo pidió el jugador en el menú, y se recuerda para la próxima vez que abra el juego.
 * nueva: empieza otra partida sin internet aunque ya esté en una (al cambiar la velocidad).
 */
async function cambiarModo(local, { elegido = false, nueva = false } = {}) {
  if (elegido) {
    localElegido = local;
    guardado.escribir(CLAVE_MODO, local ? 'local' : 'linea');
  } else if (!local) {
    localElegido = false;
  }
  if (local === !!salaLocal && !nueva) { pintarModo(); return; }
  let sala = null;
  if (local) {
    try {
      const { abrirSalaLocal } = await import('./sala-local.js');
      sala = await abrirSalaLocal(velocidadElegida());
    } catch {
      // El service worker guarda el motor la primera vez que se abre el juego con internet.
      mostrarAviso('El juego sin internet todavía no está guardado en este teléfono. Ábrelo una vez con internet.');
      pintarModo();
      if (!ws) conectar();
      return;
    }
  }
  salaLocal?.cerrar();
  salaLocal = sala;
  const anterior = ws;
  ws = null;
  anterior?.close();
  clearTimeout(temporizadorReconexion);
  intentos = 0;
  Object.assign(s, { conectado: false, ganadoresFin: null, todosPerdieron: false, esperandoResultado: false, eligiendo: false });
  mostrarAviso(null);
  pintarModo();
  anunciar(local
    ? `Juegas sin internet contra ${NUMERO_BOTS} jugadores simulados, a velocidad ${VELOCIDADES[velocidadElegida()].nombre.toLowerCase()}.`
    : 'Volviste a la sala en línea.');
  conectar();
}

function pintarModo() {
  document.body.classList.toggle('sin-internet', !!salaLocal);
  ui.sinInternet.hidden = !!salaLocal;
  pintarVolver();
  pintarInfo();
  pintarMenu();
}

/**
 * Si se llegó al juego sin internet porque se cayó la red, la hoja de fin ofrece volver a la
 * sala en cuanto hay red. Si el jugador lo eligió en el menú, no se le insiste.
 */
function pintarVolver() {
  ui.volverSala.hidden = !(salaLocal && navigator.onLine && !localElegido);
}

ui.sinInternet.addEventListener('click', () => cambiarModo(true));
ui.botonVolverSala.addEventListener('click', () => cambiarModo(false, { elegido: true }));

// ---- Menú: dónde se juega y la velocidad sin internet ----

const radios = (nombre) => /** @type {NodeListOf<HTMLInputElement>} */ (ui.menu.querySelectorAll(`input[name="${nombre}"]`));

function pintarMenu() {
  const modo = salaLocal ? 'local' : 'linea';
  const velocidad = velocidadElegida();
  for (const r of radios('modo')) r.checked = r.value === modo;
  for (const r of radios('velocidad')) r.checked = r.value === velocidad;
  ui.menuNota.textContent = salaLocal
    ? 'Al cambiar la velocidad empieza una partida nueva.'
    : 'La velocidad se usa cuando juegas sin internet.';
}

ui.botonMenu.addEventListener('click', () => { pintarMenu(); ui.menu.showModal(); });
ui.menuCerrar.addEventListener('click', () => ui.menu.close());
ui.menu.addEventListener('click', (e) => { if (e.target === ui.menu) ui.menu.close(); });
for (const r of radios('modo')) {
  r.addEventListener('change', () => { if (r.checked) cambiarModo(r.value === 'local', { elegido: true }); });
}
for (const r of radios('velocidad')) {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    guardado.escribir(CLAVE_VELOCIDAD, velocidadValida(r.value));
    if (salaLocal) cambiarModo(true, { nueva: true });
    else pintarMenu();
  });
}

async function alCerrar() {
  s.conectado = false;
  s.esperandoResultado = false;
  s.eligiendo = false;
  // Un rechazo antes de abrir puede ser sala llena o cuota agotada: la sala lo explica con un 503.
  if (!abrio && await revisarAdmision()) return;
  programarReconexion();
}

/** Pregunta a /ws sin pedir WebSocket. Si la sala responde 503 con su razón, manda a la página de sala llena. */
async function revisarAdmision() {
  try {
    const r = await fetch(`/ws?t=${token}`, { cache: 'no-store' });
    if (r.status !== 503) return false;
    const { razon, reintentarEnMs } = await r.json();
    if (razon !== 'llena' && razon !== 'cuota') return false;
    location.assign(`/sala-llena?razon=${encodeURIComponent(razon)}&ms=${Math.max(5000, Number(reintentarEnMs) || 0)}`);
    return true;
  } catch {
    return false;
  }
}

function programarReconexion() {
  const espera = Math.min(15000, 1000 * 2 ** intentos) + Math.random() * 400;
  intentos += 1;
  proximoIntento = Date.now() + espera;
  temporizadorReconexion = setTimeout(conectar, espera);
  congelarCuentas();
  pintarAvisoConexion();
  actualizarBoton();
}

function pintarAvisoConexion() {
  if (s.conectado || !proximoIntento) return;
  const seg = Math.max(1, Math.ceil((proximoIntento - Date.now()) / 1000));
  if (!s.huella) ui.cargando.textContent = `No pudimos conectar con la sala. Reintentamos en ${seg} s.`;
  mostrarAviso(`Sin conexión con la sala. Reintentamos en ${seg} s.`);
}

function mostrarAviso(texto) {
  ui.aviso.hidden = !texto;
  if (texto) ui.avisoTexto.textContent = texto;
}

ui.reintentar.addEventListener('click', () => {
  intentos = 0;
  if (ws && ws.readyState === WebSocket.OPEN) return;
  conectar();
});

/** Sin conexión, las cuentas regresivas no avanzan con datos viejos. */
function congelarCuentas() {
  ui.barraTiempo.style.animationPlayState = 'paused';
  if (s.huella) {
    ui.cantorEtiqueta.textContent = 'Sin conexión con la sala';
    if (s.fase === FASE.ESPERA) ui.cantorNombre.textContent = 'En pausa';
  }
}

// ---- Mensajes de la sala ----

function manejar(m) {
  switch (m.tipo) {
    case T.ESTADO: alEstado(m); break;
    case T.ELECCION:
      s.eligiendo = false;
      guardarPase(s.ronda, (s.base + m.indice) % 1000, m.pase);
      if (m.ok) guardarCartaPreferida((s.base + m.indice) % 1000);
      // La sala responde con la tabla que quedó elegida: si rechazó el cambio, es la anterior.
      if (s.tablas[m.indice] && m.indice !== s.elegida) {
        s.elegida = m.indice;
        s.tabla = s.tablas[m.indice];
        s.marcadas = 0;
        construirTabla();
      }
      pintarEleccion();
      if (m.ok) {
        anunciar(m.indice === 0 ? 'Juegas con tu carta de siempre.' : `Cambiaste a ${textoOpcion(m.indice).toLowerCase()}. Te la guardamos para las siguientes rondas.`);
        hablar([lineaDeEleccion(m.indice)]);
      } else decir('Ya no se puede cambiar de carta.');
      break;
    case T.CARTA: {
      if (m.ronda !== s.ronda || m.indice <= s.cantadas.length) return;
      s.cantadas.push(m.carta);
      s.fase = FASE.CANTANDO;
      // El aviso de que todos perdieron acompaña la espera; con la primera carta ya no hace falta.
      if (s.todosPerdieron) {
        s.todosPerdieron = false;
        if (ui.mensaje.textContent === AVISO_TODOS_PERDIERON) decir('');
      }
      s.msEntreCartas = m.msSiguiente || s.msEntreCartas;
      s.limite = Date.now() + m.msSiguiente;
      ui.eleccion.hidden = true;
      anunciar(`Salió ${NOMBRES[m.carta - 1]}. ${gritoPara(m.carta, s.huella) ?? ''}`);
      agacharMusica();
      sonar('carta');
      // El ritmo de la sala decide si va la frase: la sala alarga la carta lo que haga falta,
      // así que un tiempo de 6 s o más solo se da a ritmo de sala en línea. Después de la última
      // carta el tiempo es la gracia, no el ritmo: se usa el de las cartas anteriores.
      if (m.indice < s.catalogo && m.msSiguiente) s.ritmoMs = m.msSiguiente;
      cantar(lineasDeCarta({
        carta: m.carta, indice: m.indice, catalogo: s.catalogo, ronda: s.ronda,
        indiceGrito: indiceGrito(m.carta, s.huella), ritmoMs: s.ritmoMs,
      }));
      pintarCantor(true);
      pintarInerte();
      pintarInfo();
      pintarHistorial();
      pintarEspectador();
      actualizarBoton();
      break;
    }
    case T.STATS:
      // Cuando alguien llena su carta, el gritón lo canta para toda la sala, una vez por ronda.
      if (m.ganadores > 0 && s.ganadores === 0 && !s.lugar) gritarLoteria();
      s.jugadores = m.jugadores;
      s.ganadores = m.ganadores;
      pintarInfo();
      break;
    case T.RESULTADO:
      s.esperandoResultado = false;
      if (m.ok) {
        s.lugar = m.lugar;
        if (gano(s)) {
          decir(`¡Lotería! Llegaste en el lugar ${m.lugar}.`, true);
          sonar('ganar');
          hablar(s.gritoRonda === s.ronda ? ['JUE-05'] : [gritoDeLoteria(s.ronda), 'JUE-05']);
          s.gritoRonda = s.ronda;
        } else {
          // Llenó su carta, pero ya no entra en el cupo de ganadores: su lugar, sin celebración.
          decir(`Llenaste tu carta en el lugar ${m.lugar}. ${textoCupo(s.cupo)}`);
        }
      } else if (m.motivo === MOTIVO.DESCALIFICADO) {
        s.descalificado = true;
        sacudir(ui.botonLoteria);
        sonar('falsa');
        decir('¡Falsa lotería! Quedas fuera de esta ronda.');
        anunciar('Falsa lotería: tu carta no estaba llena. Quedas fuera de esta ronda.');
        hablar(['JUE-03']);
      } else if (m.motivo === MOTIVO.MUY_SEGUIDO) {
        decir('Espera un momento para volver a gritar.');
      } else if (m.motivo === MOTIVO.ESPECTADOR) {
        decir('Estás mirando: juegas la siguiente.');
        hablar(['INI-09']);
      } else {
        decir('Esta ronda ya no está en juego.');
      }
      actualizarBoton();
      break;
    case T.CUPO:
      if (m.ronda !== s.ronda) return;
      s.cupo = m.cupo;
      pintarGano();
      actualizarBoton();
      if (s.fase === FASE.TERMINADA) pintarFin();
      break;
    case T.TU_ESTADO:
      s.miEstado = m.estado;
      s.estadoElegido = m.elegido;
      pintarApodo();
      break;
    case T.GANADORES:
      if (m.ronda !== s.ronda) return;
      s.ganadoresFin = m;
      pintarFin();
      break;
    case T.FIN:
      if (m.ronda !== s.ronda) return;
      // Sin ganadores y sin pausa final: todos gritaron en falso y la sala empieza otra ronda ya.
      s.todosPerdieron = m.ganadores === 0 && m.msSiguiente === 0;
      s.fase = FASE.TERMINADA;
      s.semilla = m.semilla;
      s.ganadores = m.ganadores;
      s.limite = Date.now() + m.msSiguiente;
      verificar();
      pintarTodo(false);
      anunciar(`Terminó la ronda. ${textoResultado(s)}${s.verificacion?.ok ? ' La baraja no se tocó.' : ''}`);
      hablar([
        ...lineasDeFin({ gano: gano(s), ganadores: m.ganadores, espectador: s.espectador }),
        ...(s.verificacion?.ok ? ['JUE-08'] : []),
      ]);
      break;
  }
}

// Corto para caber en un renglón: un mensaje de dos renglones cambiaría el tamaño de la carta.
const AVISO_TODOS_PERDIERON = 'Todos gritaron en falso. Va otra ronda.';

function gritarLoteria() {
  if (s.gritoRonda === s.ronda) return;
  s.gritoRonda = s.ronda;
  hablar([gritoDeLoteria(s.ronda)]);
}

function alEstado(m) {
  const otraRonda = !s.huella || !igualesBytes(s.huella, m.huella);
  const otraTabla = otraRonda || m.elegida !== s.elegida || m.base !== s.base || m.tablas.length !== s.tablas.length;
  Object.assign(s, {
    ronda: m.ronda, fase: m.fase, figura: m.figura, catalogo: m.catalogo,
    tablas: m.tablas, elegida: m.elegida, base: m.base, tabla: m.tabla, espectador: m.espectador, descalificado: !!m.descalificado,
    cantadas: m.cantadas, huella: m.huella, semilla: m.semilla, lugar: m.lugar,
    jugadores: m.jugadores, ganadores: m.ganadores, limite: Date.now() + m.msSiguiente,
    conectado: true, esperandoResultado: false, eligiendo: false,
  });
  guardarPase(m.ronda, m.numeroCarta, m.pase);
  if (!m.espectador && m.tablas.length) guardarCartaPreferida(m.numeroCarta);
  intentos = 0;
  proximoIntento = 0;
  mostrarAviso(null);
  ui.barraTiempo.style.animationPlayState = 'running';
  if (otraRonda) {
    s.verificacion = null;
    s.cupo = 0;
    decir('');
    if (s.todosPerdieron) {
      decir(AVISO_TODOS_PERDIERON);
      ui.mensaje.classList.add('aviso');
      anunciar('Nadie tenía la carta llena: todos gritaron en falso. Va otra ronda.');
    }
  }
  pintarGano();
  if (otraTabla) {
    s.marcadas = cargarMarcas();
    construirTabla();
  }
  if (s.fase === FASE.TERMINADA && s.semilla) verificar();
  pintarTodo(otraRonda);
  if (otraRonda && s.fase === FASE.ESPERA) {
    anunciar('Nueva ronda. Elige tu carta. Gana quien llene toda su carta.');
    hablar(LINEAS_ESPERA);
  }
}

function verificar() {
  // En el teléfono la baraja la revolvió el propio dispositivo: no hay sorteo de la sala que comprobar.
  if (salaLocal) { s.verificacion = null; return; }
  const r = verificarRonda({ semilla: s.semilla, huella: s.huella, cantadas: s.cantadas, catalogo: s.catalogo });
  s.verificacion = { ok: r.ok, huella: aHex(s.huella) };
}

// ---- Tabla, elección y frijoles ----

/** Cartas chicas (tabla, miniaturas, historial): variante compacta con nombre y número legibles. */
function cartaChica(carta) {
  return svgCarta(carta, { compacta: true });
}

// Con teclado la tabla es una sola parada de Tab: las flechas se mueven entre casillas
// y Enter o Espacio ponen el frijol (tabindex itinerante).
let casillaConFoco = 0;

function construirTabla() {
  ui.tabla.replaceChildren();
  casillaConFoco = 0;
  if (s.espectador || !s.tabla.length) {
    ui.tabla.hidden = true;
    return;
  }
  s.tabla.forEach((carta, i) => {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'casilla';
    boton.tabIndex = i === 0 ? 0 : -1;
    boton.innerHTML = cartaChica(carta);
    boton.addEventListener('click', () => { casillaConFoco = i; tocar(i); });
    boton.addEventListener('keydown', (e) => moverEnTabla(e, i));
    ui.tabla.append(boton);
    if (s.marcadas & (1 << i)) ponerFrijol(boton, i, false);
    etiquetarCasilla(boton, i);
  });
  ui.cargando.hidden = true;
  ui.tabla.hidden = false;
  pintarInerte();
}

function moverEnTabla(e, i) {
  const pasos = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 };
  let destino;
  if (e.key in pasos) destino = i + pasos[e.key];
  else if (e.key === 'Home') destino = i - (i % 4);
  else if (e.key === 'End') destino = i - (i % 4) + 3;
  else return;
  e.preventDefault();
  if (destino < 0 || destino > 15) return;
  const casillas = ui.tabla.children;
  casillas[i].tabIndex = -1;
  casillas[destino].tabIndex = 0;
  casillas[destino].focus();
  casillaConFoco = destino;
}

/** En la espera la tabla es una vista previa y al final ya no se juega: fuera del foco y del lector. */
function pintarInerte() {
  ui.tabla.inert = s.fase !== FASE.CANTANDO;
}

function etiquetarCasilla(boton, i) {
  const marcada = !!(s.marcadas & (1 << i));
  // El nombre accesible empieza con lo que se ve en la carta (número y nombre), para que
  // quien juega con control por voz pueda decir lo que lee (WCAG 2.5.3).
  boton.setAttribute('aria-label', `${s.tabla[i]} ${NOMBRES[s.tabla[i] - 1]}${marcada ? ', con frijol' : ''}`);
  boton.setAttribute('aria-pressed', String(marcada));
}

function ponerFrijol(boton, i, animar) {
  // Cada casilla tiene su propio giro y desacomodo, como si el frijol se pusiera a mano.
  const giro = ((i * 47 + s.ronda * 29) % 70) - 35;
  const x = 50 + (((i * 13 + s.ronda) % 9) - 4);
  const y = 50 + (((i * 7 + s.ronda) % 7) - 3);
  const frijol = document.createElement('span');
  frijol.className = animar ? 'frijol cae' : 'frijol';
  frijol.style.left = `${x}%`;
  frijol.style.top = `${y}%`;
  frijol.innerHTML = `<span class="frijol-sombra"></span><span class="frijol-cuerpo"><span class="frijol-giro">${SVG_FRIJOL}</span></span>`;
  // Con CSSOM y no con un atributo style: la política de seguridad no permite estilos en línea.
  frijol.querySelector('.frijol-giro').style.transform = `rotate(${giro}deg)`;
  boton.append(frijol);
}

function sacudir(elemento) {
  elemento.classList.remove('sacude');
  void elemento.offsetWidth;
  elemento.classList.add('sacude');
}

/** La primera opción es la carta que el jugador conserva; las otras dos son para cambiar. */
function textoOpcion(i) {
  return ['Tu carta', 'Otra', 'Otra más'][i] ?? `Carta ${i + 1}`;
}

// Easter egg: siete toques seguidos en la misma casilla tiran todos los frijoles.
let racha = RACHA_VACIA;
let ultimoToque = SIN_TOQUE;

/** Capa fija sobre la pantalla para los frijoles que vuelan. */
function capaDeVuelo() {
  let capa = document.getElementById('capa-vuelo');
  if (!capa) {
    capa = document.createElement('div');
    capa.id = 'capa-vuelo';
    capa.className = 'capa-vuelo';
    capa.setAttribute('aria-hidden', 'true');
    document.body.append(capa);
  }
  return capa;
}

function tirarFrijoles() {
  const frijoles = [...ui.tabla.querySelectorAll('.frijol')];
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  frijoles.forEach((f, k) => {
    if (quieto) { f.remove(); return; }
    // El vuelo pasa a una capa sobre toda la pantalla: dentro de la tabla, Safari lo recorta en
    // el borde de la tabla y los frijoles desaparecían casi al salir.
    const r = f.getBoundingClientRect();
    f.classList.remove('cae');
    f.style.left = `${r.left + r.width / 2}px`;
    f.style.top = `${r.top + r.height / 2}px`;
    f.style.width = `${r.width}px`;
    capaDeVuelo().append(f);
    // Cada frijol salta en su propia dirección, como si se volteara la carta, y cae por su peso.
    const angulo = (k * 137.5 + Math.random() * 40) * (Math.PI / 180);
    f.style.setProperty('--dx', `${Math.round(Math.cos(angulo) * (90 + Math.random() * 130))}px`);
    f.style.setProperty('--alto', `${Math.round(70 + Math.random() * 90)}px`);
    f.style.setProperty('--dy', `${Math.round(160 + Math.random() * 220)}px`);
    f.style.setProperty('--giro', `${Math.round(Math.random() * 900 - 450)}deg`);
    f.classList.add('vuela');
    const quitar = (evento) => {
      if (evento.animationName !== 'vuela') return;
      f.removeEventListener('animationend', quitar);
      f.remove();
    };
    f.addEventListener('animationend', quitar);
  });
  sonar('tirar');
  s.marcadas = 0;
  [...ui.tabla.children].forEach((b, i) => etiquetarCasilla(b, i));
  guardarMarcas();
  pintarHistorial();
  pintarInfo();
  decir('¡Se tiraron todos los frijoles!');
  anunciar('Se tiraron todos los frijoles.');
  hablar(['JUE-09']);
}

function tocar(i) {
  const boton = ui.tabla.children[i];
  const nombre = NOMBRES[s.tabla[i] - 1];
  const bit = 1 << i;
  if (s.fase === FASE.ESPERA) {
    sacudir(boton);
    sonar('error');
    decirBreve('Espera a que salga la primera carta.');
    return;
  }
  if (s.fase === FASE.TERMINADA) {
    decirBreve('La ronda ya terminó.');
    return;
  }
  const ahora = performance.now();
  // Todo toque cuenta para el easter egg: 7 en la misma casilla, por rápidos que sean.
  const toque = registrarToque(racha, i, ahora);
  racha = toque.racha;
  if (toque.tirar) {
    tirarFrijoles();
    return;
  }
  // Un rebote del toque anterior no pone y quita el frijol al instante.
  if (esRepique(ultimoToque, i, ahora)) return;
  ultimoToque = { casilla: i, t: ahora };
  // Como en la mesa: el frijol se pone donde uno quiera; equivocarse se paga al gritar.
  if (s.marcadas & bit) {
    s.marcadas &= ~bit;
    // Se quita el frijol puesto, no uno que todavía va volando por el easter egg: si se quitara el
    // que vuela, el puesto se quedaría en la casilla sin estar marcado.
    boton.querySelectorAll('.frijol:not(.vuela)').forEach((f) => f.remove());
    sonar('quitar');
    decirBreve(`Quitaste el frijol de ${nombre}.`);
  } else {
    s.marcadas |= bit;
    ponerFrijol(boton, i, true);
    sonar('frijol');
    decir('');
  }
  etiquetarCasilla(boton, i);
  guardarMarcas();
  pintarHistorial();
  // El conteo de frijoles de la línea de la sala cambia al momento, no hasta la siguiente carta.
  pintarInfo();
}

function pintarEleccion() {
  const visible = s.conectado && s.fase === FASE.ESPERA && !s.espectador && s.tablas.length === 3;
  ui.eleccion.hidden = !visible;
  if (!visible) return;
  if (ui.eleccionOpciones.children.length !== 3 || ui.eleccionOpciones.dataset.ronda !== String(s.ronda)) {
    ui.eleccionOpciones.dataset.ronda = String(s.ronda);
    ui.eleccionOpciones.replaceChildren(...s.tablas.map((tabla, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'opcion-tabla';
      b.setAttribute('role', 'radio');
      // La tabla elegida se ve abajo a tamaño de juego; aquí basta el número y, para el lector, sus primeras cartas.
      b.setAttribute('aria-label', `${textoOpcion(i)}: empieza con ${tabla.slice(0, 4).map((c) => NOMBRES[c - 1]).join(', ')}`);
      b.textContent = textoOpcion(i);
      b.addEventListener('click', () => elegirTabla(i));
      b.addEventListener('keydown', (e) => moverEleccion(e, i));
      return b;
    }));
  }
  [...ui.eleccionOpciones.children].forEach((b, i) => {
    const elegida = i === s.elegida;
    b.setAttribute('aria-checked', String(elegida));
    b.tabIndex = elegida ? 0 : -1;
    b.setAttribute('aria-busy', String(s.eligiendo));
  });
}

/** Flechas dentro del grupo de radio, como pide el patrón de ARIA. */
function moverEleccion(e, i) {
  const pasos = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!(e.key in pasos)) return;
  e.preventDefault();
  const siguiente = (i + pasos[e.key] + 3) % 3;
  elegirTabla(siguiente);
  ui.eleccionOpciones.children[siguiente]?.focus();
}

function elegirTabla(i) {
  if (s.fase !== FASE.ESPERA || s.espectador || i === s.elegida) return;
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(codificarElijo(s.ronda, i));
  s.eligiendo = true;
  // Se muestra de inmediato; si la sala la rechaza, ELECCION la regresa.
  s.elegida = i;
  s.tabla = s.tablas[i];
  s.marcadas = 0;
  construirTabla();
  pintarEleccion();
}

ui.botonLoteria.addEventListener('click', () => {
  if (s.fase !== FASE.CANTANDO || s.espectador || s.lugar || s.descalificado || s.esperandoResultado) return;
  // La sala decide: gana si ya salieron las 16 cartas de su carta, con o sin frijoles;
  // si no, es falsa lotería y el jugador queda fuera de la ronda.
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    decir('Sin conexión. Espera un momento.');
    return;
  }
  ws.send(codificarLoteria(s.ronda, s.marcadas));
  s.esperandoResultado = true;
  actualizarBoton();
  // Si la sala tarda, el gritón avisa que está revisando; si responde enseguida, no hace falta.
  setTimeout(() => { if (s.esperandoResultado) hablar(['JUE-02']); }, 400);
  setTimeout(() => {
    if (!s.esperandoResultado) return;
    s.esperandoResultado = false;
    actualizarBoton();
    decir('La sala no respondió. Intenta otra vez.');
  }, 6000);
});

// ---- Compartir el lugar (HU-19) ----

ui.botonCompartir.addEventListener('click', async () => {
  if (!s.lugar || ui.botonCompartir.disabled) return;
  ui.botonCompartir.disabled = true;
  ui.botonCompartir.textContent = 'Preparando la imagen…';
  try {
    // Se carga al tocar: quien no gana no descarga el código ni la fuente.
    const { compartirResultado } = await import('./compartir.js');
    const estado = s.miEstado > 0 ? ESTADOS[s.miEstado - 1]?.nombre ?? '' : '';
    const resultado = await compartirResultado({
      lugar: s.lugar, ganadores: s.ganadores, ronda: s.ronda, apodo, estado,
      tabla: s.tabla, sitio: location.host, url: location.origin,
    });
    if (resultado === 'descargada') anunciar('La imagen se guardó en tus descargas.');
    ui.botonCompartir.textContent = 'Compartir mi lugar';
  } catch {
    // El pie está oculto en el fin de ronda: el aviso va en el mismo botón.
    ui.botonCompartir.textContent = 'No salió la imagen. Toca para intentar otra vez';
    anunciar('No se pudo preparar la imagen. Intenta otra vez.');
  } finally {
    ui.botonCompartir.disabled = false;
  }
});

// ---- Historial ----

ui.botonHistorial.addEventListener('click', () => {
  ui.historial.showModal();
  pintarHistorial();
});
ui.historialCerrar.addEventListener('click', () => ui.historial.close());
ui.historial.addEventListener('click', (e) => { if (e.target === ui.historial) ui.historial.close(); });

function pintarHistorial() {
  ui.contadorCantadas.textContent = String(s.cantadas.length);
  if (!ui.historial.open) return;
  const mias = new Set(s.tabla);
  ui.historialVacio.hidden = s.cantadas.length > 0;
  ui.historialLista.replaceChildren(...s.cantadas.map((carta, i) => ({ carta, orden: i + 1 })).reverse().map(({ carta, orden }) => {
    const li = document.createElement('li');
    const mia = mias.has(carta) && !s.espectador;
    if (mia) li.className = 'mia';
    li.innerHTML = `<span class="orden">${orden}.</span>${cartaChica(carta)}<span>${NOMBRES[carta - 1]}</span>${mia ? '<span class="etiqueta-mia">En tu carta</span>' : ''}`;
    return li;
  }));
}

// ---- Pintar ----

// El pie muestra un solo mensaje. Durante la gracia final el aviso urgente es el mensaje de base,
// y cualquier otro mensaje lo reemplaza unos segundos antes de que el aviso regrese.
let mensajeTemporalHasta = 0;

function decir(texto, gano = false) {
  mensajeTemporalHasta = texto && enGracia() ? Date.now() + 3000 : 0;
  ui.mensaje.textContent = texto;
  ui.mensaje.classList.toggle('gano', gano);
  ui.mensaje.classList.remove('urgente', 'aviso');
  ui.pie.classList.toggle('gano', gano);
  if (!texto) pintarMensajeGracia();
}

let borrarBreve = 0;

/**
 * Aviso que responde a un toque. Se borra solo a los 3 s: comparte su renglón con el apodo
 * y no debe taparlo el resto de la ronda.
 */
function decirBreve(texto) {
  decir(texto);
  clearTimeout(borrarBreve);
  borrarBreve = setTimeout(() => { if (ui.mensaje.textContent === texto) decir(''); }, 3000);
}

function pintarMensajeGracia() {
  const urgente = enGracia() && !s.lugar && !s.espectador && s.conectado;
  if (!urgente) {
    if (ui.mensaje.classList.contains('urgente')) {
      ui.mensaje.classList.remove('urgente');
      ui.mensaje.textContent = '';
    }
    return;
  }
  if (Date.now() < mensajeTemporalHasta) return;
  const seg = segundosRestantes();
  const texto = seg > 0 ? `¡Última carta! ${seg} s para gritar` : 'La ronda está por cerrar';
  if (!ui.mensaje.classList.contains('urgente')) {
    ui.mensaje.classList.add('urgente');
    // La raya de tiempo debajo del aviso sigue el tiempo real de la gracia aunque el aviso se haya interrumpido.
    const total = Math.max(1000, s.msEntreCartas);
    const transcurrido = Math.min(total, Math.max(0, total - (s.limite - Date.now())));
    ui.mensaje.style.setProperty('--gracia-total', `${total}ms`);
    ui.mensaje.style.setProperty('--gracia-transcurrido', `-${transcurrido}ms`);
  }
  if (ui.mensaje.textContent !== texto) ui.mensaje.textContent = texto;
}

function anunciar(texto) {
  ui.anuncio.textContent = texto;
}

function contarFrijoles(mascara) {
  let n = 0;
  for (let m = mascara; m; m &= m - 1) n += 1;
  return n;
}

/** El pie se vuelve el aviso grana solo para quien ganó (ver gano en estado-ui.js). */
function pintarGano() {
  ui.pie.classList.toggle('gano', gano(s) && s.fase === FASE.CANTANDO);
}

function segundosRestantes() {
  return Math.max(0, Math.ceil((s.limite - Date.now()) / 1000));
}

function pintarTodo(otraRonda) {
  pintarInfo();
  pintarCantor(otraRonda || s.fase === FASE.CANTANDO);
  pintarEleccion();
  pintarEspectador();
  pintarHistorial();
  pintarFin();
  actualizarBoton();
}

function pintarApodo() {
  // El apodo se ve toda la partida. Cambiarlo, o cambiar el estado, solo en la espera: durante
  // el canto la línea ocupa el lugar del mensaje cuando este no tiene nada que decir.
  ui.apodoLinea.hidden = !s.conectado || s.espectador;
  const espera = s.fase === FASE.ESPERA;
  ui.apodoDesde.hidden = !espera;
  ui.apodoPrefijo.hidden = !espera;
  ui.botonApodo.hidden = !espera;
  const nombre = ESTADOS[s.miEstado - 1]?.nombre;
  ui.apodoEstado.hidden = espera || !nombre;
  ui.apodoEstado.textContent = nombre ? `· ${nombre}` : '';
  const valor = s.miEstado === 0 && !s.estadoElegido ? '' : String(s.miEstado);
  if (ui.selectorEstado.value !== valor) ui.selectorEstado.value = valor;
}

// ---- Estado para el mapa de ganadores ----
// La sala propone el que Cloudflare deduce de la conexión, que en México a veces sale en otro
// estado (muchas redes salen por la Ciudad de México). Lo que el jugador elige se guarda en su
// teléfono y gana sobre lo deducido.

function estadoElegido() {
  const guardado_ = guardado.leer('loteria:estado');
  const n = Number.parseInt(guardado_ ?? '', 10);
  return Number.isInteger(n) && n >= 0 && n <= ESTADOS.length ? n : null;
}

ui.selectorEstado.replaceChildren(
  new Option('elige tu estado', '', true, true),
  ...ESTADOS.map((e, i) => new Option(e.nombre, String(i + 1))),
  new Option('prefiero no decir', '0'),
);
ui.selectorEstado.options[0].disabled = true;
ui.selectorEstado.options[0].hidden = true;
ui.selectorEstado.addEventListener('change', () => {
  const n = Number.parseInt(ui.selectorEstado.value, 10);
  if (!Number.isInteger(n)) return;
  guardado.escribir('loteria:estado', String(n));
  s.miEstado = n;
  s.estadoElegido = true;
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(codificarMiEstado(n));
  anunciar(n === 0 ? 'No aparecerás en el mapa de ganadores.' : `Juegas desde ${ESTADOS[n - 1].nombre}.`);
  pintarApodo();
});

function pintarInfo() {
  // Mientras conecta (también al cambiar de sala) no se muestran los datos de la sala anterior.
  if (!s.conectado) {
    ui.infoSala.textContent = salaLocal ? 'Sin internet · preparando la partida…' : 'Conectando con la sala…';
    pintarApodo();
    return;
  }
  const gente = `${s.jugadores} ${s.jugadores === 1 ? 'jugador' : 'jugadores'}`;
  const ganadores = s.fase === FASE.CANTANDO && s.ganadores > 0 ? ` · ${s.ganadores} ${s.ganadores === 1 ? 'ganador' : 'ganadores'}` : '';
  const marcadas = s.fase === FASE.CANTANDO && !s.espectador ? ` · ${contarFrijoles(s.marcadas)} de 16 frijoles` : '';
  if (salaLocal) {
    // Los simulados entran poco a poco; se dice desde el principio cuántos son.
    const otros = salaLocal.numeroBots;
    const velocidad = VELOCIDADES[salaLocal.velocidad].nombre;
    // Cantando, los frijoles ocupan el lugar de los simulados para que quepa en un renglón.
    const gente_ = s.fase === FASE.CANTANDO ? '' : ` · ${otros} ${otros === 1 ? 'simulado' : 'simulados'}`;
    ui.infoSala.textContent = `Sin internet · ${velocidad} · Ronda ${s.ronda}${gente_}${ganadores}${marcadas}`;
  } else {
    ui.infoSala.textContent = `Ronda ${s.ronda} · ${gente}${ganadores}${marcadas}`;
  }
  pintarApodo();
}

let ultimoSegundo = -1;

function pintarCantor(animar) {
  ultimoSegundo = -1;
  if (s.fase === FASE.ESPERA) {
    ui.cantorEtiqueta.textContent = 'Pura llena';
    ui.cantorVerso.textContent = 'Gana quien llene toda su carta.';
    pintarCuentaEspera();
    reiniciarBarra(s.limite - Date.now());
    return;
  }
  const ultima = s.cantadas[s.cantadas.length - 1];
  if (!ultima) return;
  ui.cantorCarta.innerHTML = svgCarta(ultima);
  if (animar && s.fase === FASE.CANTANDO) {
    ui.cantorCarta.classList.remove('entra');
    void ui.cantorCarta.offsetWidth;
    ui.cantorCarta.classList.add('entra');
  }
  ui.cantorNombre.textContent = NOMBRES[ultima - 1];
  ui.cantorVerso.textContent = gritoPara(ultima, s.huella) ?? '';
  if (s.fase === FASE.CANTANDO) {
    // Tras la última carta la sala da unos segundos de gracia para gritar: la barra los cuenta.
    if (enGracia()) pintarCuentaGracia();
    else ui.cantorEtiqueta.textContent = `Salió, carta ${s.cantadas.length} de ${s.catalogo}:`;
    reiniciarBarra(s.limite - Date.now());
  } else {
    ui.cantorEtiqueta.textContent = `Última carta, ${s.cantadas.length} de ${s.catalogo}:`;
    reiniciarBarra(0);
  }
}

function enGracia() {
  return s.fase === FASE.CANTANDO && s.cantadas.length >= s.catalogo;
}

function pintarCuentaGracia() {
  ui.cantorEtiqueta.textContent = `Última carta, ${s.cantadas.length} de ${s.catalogo}:`;
  pintarMensajeGracia();
}

function pintarCuentaEspera() {
  const seg = segundosRestantes();
  if (seg === ultimoSegundo) return;
  ultimoSegundo = seg;
  ui.cantorCarta.innerHTML = svgReverso(String(seg));
  ui.cantorNombre.textContent = seg > 0 ? `Empieza en ${seg} s` : 'Ya casi';
}

function reiniciarBarra(ms) {
  const barra = ui.barraTiempo;
  barra.style.animation = 'none';
  void barra.offsetWidth;
  barra.style.animation = ms > 0 ? `avance ${Math.round(ms)}ms linear forwards` : 'none';
  barra.style.animationPlayState = 'running';
}

function pintarEspectador() {
  // Al terminar, el panel de fin ya dice cuándo empieza la siguiente ronda: la caja se va para no repetirlo.
  ui.espectador.hidden = !s.espectador || s.fase !== FASE.CANTANDO;
  if (ui.espectador.hidden) return;
  ui.cargando.hidden = true;
  const recientes = s.cantadas.slice(-4).reverse();
  if (ui.espectadorCartas.dataset.ultima !== String(s.cantadas.length)) {
    ui.espectadorCartas.dataset.ultima = String(s.cantadas.length);
    ui.espectadorCartas.replaceChildren(...recientes.map((carta) => {
      const li = document.createElement('li');
      li.innerHTML = `${cartaChica(carta)}<span class="solo-lector">${NOMBRES[carta - 1]}</span>`;
      return li;
    }));
  }
  const ms = msHastaSiguienteRonda({
    catalogo: s.catalogo,
    cantadas: s.cantadas.length,
    msEntreCartas: s.msEntreCartas,
    msParaSiguienteCarta: Math.max(0, s.limite - Date.now()),
  });
  ui.espectadorCuenta.textContent = `Faltan ${s.catalogo - s.cantadas.length} cartas: tu ronda empieza en unos ${duracionAproximada(ms)}.`;
}

function pintarFin() {
  const terminada = s.fase === FASE.TERMINADA;
  ui.fin.hidden = !terminada;
  // El pie conserva su lugar (invisible) para que la tabla no cambie de tamaño al terminar.
  ui.pie.classList.toggle('oculto', terminada);
  ui.pie.inert = terminada;
  pintarInerte();
  if (!terminada) return;
  ui.finTitulo.textContent = `Terminó la ronda ${s.ronda}`;
  // El botón ¡Lotería! desaparece al ganar y el pie se vuelve inerte al terminar: si el foco
  // estaba ahí, se perdería en la página. Pasa al título de la hoja de fin (WCAG 2.4.3).
  const foco = document.activeElement;
  if (!foco || foco === document.body || ui.pie.contains(foco)) ui.finTitulo.focus({ preventScroll: true });
  pintarVolver();
  ui.finResultado.textContent = textoResultado(s);
  // Al ganar, el crédito de la voz que cantó la ronda.
  ui.finCredito.hidden = !gano(s);
  ui.finCredito.textContent = gano(s) ? CREDITO_DOBLAJE : '';
  // Solo en la sala: contra los simulados del teléfono no hay lugar que presumir.
  ui.compartir.hidden = !(s.lugar > 0 && !salaLocal);
  const ganadores = s.ganadoresFin?.ronda === s.ronda ? s.ganadoresFin : null;
  ui.finGanadores.hidden = !ganadores;
  ui.finGanadores.innerHTML = ganadores
    ? `<h3>Ganadores</h3>${htmlListaGanadores(ganadores, s.lugar, s.cupo || 1)}${htmlMapaGanadores(ganadores.porEstado)}`
    : '';
  const v = s.verificacion;
  if (salaLocal) {
    ui.finVerificacion.innerHTML = '<div><p><b>Partida en tu teléfono.</b> Las cartas las revolvió este dispositivo, así que esta vez no hay sorteo de la sala que comprobar.</p></div>';
  } else if (v) {
    const enlace = `/verificar?clave=${encodeURIComponent(claveDeRonda(s.ronda, v.huella))}`;
    const sello = v.ok
      ? '<svg class="sello" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#2F4F8F"/><path d="M8 14.5 L12.5 19 L20.5 9.5" fill="none" stroke="#F3E7CB" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg class="sello" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="13" fill="#B8322A"/><path d="M9 9 L19 19 M19 9 L9 19" stroke="#F3E7CB" stroke-width="3" stroke-linecap="round"/></svg>';
    const texto = v.ok
      ? `<p><b>La baraja no se tocó.</b> Este dispositivo comprobó que las cartas salieron en el orden sorteado antes de empezar. <a href="${enlace}">¿Cómo lo sabemos?</a></p>`
      : `<p><b>No pudimos confirmar el orden de la baraja.</b> Las cartas que salieron no coinciden con el sorteo del inicio. <a href="${enlace}">Ver detalles</a></p>`;
    ui.finVerificacion.innerHTML = `${sello}<div>${texto}</div>`;
  }
  pintarCuentaFin();
}

function pintarCuentaFin() {
  const seg = segundosRestantes();
  ui.finSiguiente.textContent = seg > 0 ? `La siguiente ronda empieza en ${seg} s.` : 'La siguiente ronda está por empezar.';
}

function actualizarBoton() {
  const { texto, deshabilitado } = textoBoton(s);
  ui.botonLoteria.textContent = texto;
  ui.botonLoteria.disabled = deshabilitado;
  // Al ganar, el aviso grana ocupa el lugar del botón: un solo elemento dice el resultado.
  ui.botonLoteria.hidden = gano(s) && s.fase === FASE.CANTANDO;
  pintarInfo();
}

// Un solo reloj para las cuentas regresivas. Sin conexión no avanza.
setInterval(() => {
  if (!s.conectado) { pintarAvisoConexion(); return; }
  if (s.fase === FASE.ESPERA) pintarCuentaEspera();
  else if (s.fase === FASE.TERMINADA) { pintarCuentaFin(); pintarEspectador(); }
  else {
    if (enGracia()) pintarMensajeGracia();
    if (s.espectador) pintarEspectador();
  }
}, 250);

// Si el jugador eligió jugar sin internet, se queda así. Sin red desde el principio no hay sala
// que buscar: también se juega en el teléfono.
if (guardado.leer(CLAVE_MODO) === 'local') cambiarModo(true, { elegido: true });
else if (navigator.onLine === false) cambiarModo(true);
else conectar();
addEventListener('online', pintarVolver);
addEventListener('offline', () => {
  pintarVolver();
  // Se perdió la red: no se espera a que la conexión muera sola, se ofrece jugar sin internet ya.
  if (!salaLocal && ws && ws.readyState !== WebSocket.CLOSED) ws.close();
});

// Guarda el juego en el teléfono para abrirlo y jugarlo sin internet (public/sw.js).
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
}

// Las cartas miden sus nombres con la fuente que hay al pintarlas. Si Alfa Slab One llega
// después, se vuelven a pintar para que cada nombre quepa en su banda con la fuente real.
document.fonts?.ready.then(() => {
  if (!s.huella) return;
  if (s.tabla.length) construirTabla();
  pintarTodo(false);
});

// Bienvenida: el toque de entrar despierta el audio. Al entrar, el gritón canta lo que está
// pasando en ese momento, para que el jugador no se pierda la carta que ya salió.
bienvenida(() => {
  if (s.fase === FASE.CANTANDO) cantarLaDeAhora();
  else if (s.fase === FASE.ESPERA) hablar(LINEAS_ESPERA);
});

/** Canta la última carta que salió. Con `soloSiCabe`, solo si termina antes de la siguiente. */
function cantarLaDeAhora(soloSiCabe = false) {
  if (!s.cantadas.length) return;
  const carta = s.cantadas[s.cantadas.length - 1];
  const lineas = lineasDeCarta({
    carta, indice: s.cantadas.length, catalogo: s.catalogo, ronda: s.ronda,
    indiceGrito: indiceGrito(carta, s.huella), ritmoMs: s.ritmoMs,
  });
  if (soloSiCabe && (ENTRADA_S + duracion(lineas)) * 1000 > s.limite - Date.now()) return;
  cantar(lineas);
}

// Al volver a la app la voz se había callado (voz.js): el gritón retoma con la carta de ese
// momento, si le da tiempo; si no, entra con la siguiente, al compás de la pantalla.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && s.fase === FASE.CANTANDO) cantarLaDeAhora(true);
});
