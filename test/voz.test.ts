import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { LINEAS } from '../public/js/voz-lineas.js';
import {
  ENTRADA_S, LINEAS_ESPERA, archivoDe, debeHablar, duracion, existe, fraseDe, gritoDeLoteria,
  lineaDeEleccion, lineasDeCarta, lineasDeFin, nombreDe,
} from '../public/js/voz-logica.js';
import { GRITOS, indiceGrito, gritoPara } from '../public/js/versos.js';
import { NOMBRES } from '../public/js/cartas.js';
import { PREFERENCIAS_INICIALES } from '../public/js/audio-logica.js';

const PUBLICO = new URL('../public', import.meta.url).pathname;
const IDS = Object.keys(LINEAS);

test('cada línea tiene su archivo en Opus y en MP3, y no sobra ningún archivo', () => {
  for (const id of IDS) {
    for (const f of ['opus', 'mp3'] as const) {
      assert.ok(existsSync(PUBLICO + archivoDe(id, f)), `falta ${archivoDe(id, f)}`);
    }
  }
  const archivos = readdirSync(PUBLICO + '/voz');
  assert.equal(archivos.length, IDS.length * 2, 'cada archivo de /voz/ corresponde a una línea');
});

test('los archivos de voz pesan poco', () => {
  for (const id of IDS) {
    const peso = readFileSync(PUBLICO + archivoDe(id, 'opus')).length;
    assert.ok(peso < 40_000, `${id}.opus pesa ${peso} bytes`);
  }
});

test('las 54 cartas tienen su nombre grabado y dice lo mismo que la carta', () => {
  NOMBRES.forEach((nombre, i) => {
    const id = nombreDe(i + 1, 'A');
    assert.ok(existe(id), `falta ${id}`);
    assert.equal(LINEAS[id].texto, `¡${nombre}!`);
  });
});

test('sin pasada B o C, la primera y la última carta usan la lectura A', () => {
  assert.equal(nombreDe(7, 'B'), existe('CAR-07-B') ? 'CAR-07-B' : 'CAR-07-A');
  assert.equal(nombreDe(7, 'C'), existe('CAR-07-C') ? 'CAR-07-C' : 'CAR-07-A');
});

test('cada frase grabada es la misma que se ve en pantalla', () => {
  for (const [carta, opciones] of Object.entries(GRITOS)) {
    opciones.forEach((o, i) => {
      const id = fraseDe(Number(carta), i);
      assert.ok(id, `falta la frase ${i + 1} de la carta ${carta}`);
      assert.equal(LINEAS[id].texto, o.texto, id);
    });
  }
  // Y ninguna frase grabada sobra.
  for (const id of IDS.filter((x) => x.startsWith('FRA-'))) {
    const [, carta, n] = id.split('-');
    assert.ok(GRITOS[Number(carta)]?.[Number(n) - 1], `${id} no corresponde a ninguna frase`);
  }
});

test('el gritón canta la frase que toca en la ronda', () => {
  const huella = new Uint8Array([9, 200, 31, 4]);
  for (let carta = 1; carta <= 54; carta++) {
    const i = indiceGrito(carta, huella);
    const id = fraseDe(carta, i);
    assert.equal(id ? LINEAS[id].texto : null, gritoPara(carta, huella));
  }
});

const carta = (indice: number, msSiguiente = 6000, c = 2, ronda = 4) =>
  lineasDeCarta({ carta: c, indice, catalogo: 54, ronda, indiceGrito: 0, msSiguiente });

test('a velocidad normal canta nombre y frase; en medio de la ronda usa la lectura A', () => {
  assert.deepEqual(carta(10), ['CAR-02-A', 'FRA-02-1']);
});

test('la primera carta lleva la fórmula de arranque, alternada entre rondas', () => {
  assert.deepEqual(carta(1, 6000, 5, 4).slice(0, 2), ['INI-01', nombreDe(5, 'B')]);
  assert.equal(carta(1, 6000, 5, 5)[0], 'INI-02');
});

test('la última carta se anuncia', () => {
  assert.deepEqual(carta(54, 6000, 5).slice(0, 2), ['JUE-01', nombreDe(5, 'C')]);
});

test('si no alcanza el tiempo se queda solo el nombre de la carta', () => {
  assert.deepEqual(carta(10, 2000), ['CAR-02-A']);
  assert.deepEqual(carta(1, 1500, 5), [nombreDe(5, 'B')]);
  assert.deepEqual(carta(54, 1500, 5), [nombreDe(5, 'C')]);
});

test('lo que canta cabe antes de la siguiente carta, a cualquier velocidad que lo permita', () => {
  for (const ms of [2000, 3000, 4000, 6000, 8000]) {
    for (let c = 1; c <= 54; c++) {
      for (const indice of [1, 10, 54]) {
        const ids = lineasDeCarta({ carta: c, indice, catalogo: 54, ronda: 1, indiceGrito: indiceGrito(c, null), msSiguiente: ms });
        assert.ok(ids.length >= 1);
        // El nombre de la carta va siempre; lo demás solo si cabe.
        if (ids.length > 1) assert.ok(ENTRADA_S + duracion(ids) < ms / 1000, `${c}/${indice}/${ms}: ${ids}`);
      }
    }
  }
});

test('una carta sin frase canta solo su nombre', () => {
  assert.deepEqual(lineasDeCarta({ carta: 26, indice: 10, catalogo: 54, ronda: 1, indiceGrito: -1, msSiguiente: 6000 }), ['CAR-26-A']);
});

test('al terminar la ronda dice cómo le fue al jugador', () => {
  assert.deepEqual(lineasDeFin({ lugar: 3, ganadores: 9, espectador: false }), ['JUE-04', 'JUE-05']);
  assert.deepEqual(lineasDeFin({ lugar: 0, ganadores: 0, espectador: false }), ['JUE-04', 'JUE-06']);
  assert.deepEqual(lineasDeFin({ lugar: 0, ganadores: 4, espectador: false }), ['JUE-04', 'JUE-07']);
  assert.deepEqual(lineasDeFin({ lugar: 0, ganadores: 4, espectador: true }), ['JUE-04']);
});

test('todas las líneas que usa el juego están grabadas', () => {
  const usadas = [
    ...LINEAS_ESPERA, lineaDeEleccion(0), lineaDeEleccion(1), gritoDeLoteria(0), gritoDeLoteria(1),
    'JUE-02', 'JUE-03', 'JUE-08', 'JUE-09', 'INI-09',
    ...lineasDeFin({ lugar: 1, ganadores: 1, espectador: false }),
    ...lineasDeFin({ lugar: 0, ganadores: 0, espectador: false }),
    ...lineasDeFin({ lugar: 0, ganadores: 2, espectador: false }),
  ];
  for (const id of usadas) assert.ok(existe(id), id);
});

test('la voz respeta silencio, volumen y su propio interruptor', () => {
  assert.equal(debeHablar(PREFERENCIAS_INICIALES), true);
  assert.equal(debeHablar({ ...PREFERENCIAS_INICIALES, voz: false }), false);
  assert.equal(debeHablar({ ...PREFERENCIAS_INICIALES, silencio: true }), false);
  assert.equal(debeHablar({ ...PREFERENCIAS_INICIALES, volumen: 0 }), false);
});

test('el menú de sonido da el crédito del doblaje con el mismo texto que el resto del juego', async () => {
  const { CREDITO_DOBLAJE } = await import('../public/js/creditos.js');
  const html = readFileSync(PUBLICO + '/index.html', 'utf8');
  assert.ok(html.includes(`id="audio-voz-ayuda">${CREDITO_DOBLAJE}<`), 'el texto del menú cambió sin cambiar creditos.js');
  assert.match(CREDITO_DOBLAJE, /Óscar del Toro/);
});
