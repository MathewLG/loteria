import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlListaGanadores, htmlMapaGanadores } from '../public/js/ganadores.js';
import { SIN_APODO, codificarGanadores, decodificar } from '../public/js/protocolo.js';
import { codigoDeApodo, generarApodo, apodoDeCodigo } from '../public/js/apodos.js';
import { ESTADOS, estadoDe } from '../public/js/estados.js';
import { ETIQUETAS, MAPA_ALTO, MAPA_ANCHO, TRAZOS } from '../public/js/mapa-mexico.js';

test('cada apodo generado viaja como código y vuelve igual', () => {
  for (let i = 0; i < 300; i++) {
    const apodo = generarApodo();
    assert.equal(apodoDeCodigo(codigoDeApodo(apodo)!), apodo);
  }
  assert.equal(codigoDeApodo('Tortilla Risueño 482'), null, 'sin concordancia no es un apodo válido');
  assert.equal(codigoDeApodo('<script> Valiente 100'), null);
  assert.equal(apodoDeCodigo(0xffffffff), null);
});

test('cada estado tiene contorno y punto para su número, y Cloudflare se traduce a su número', () => {
  for (const { codigo } of ESTADOS) {
    assert.match((TRAZOS as Record<string, string>)[codigo], /^M[\d. ]+Z/, codigo);
    const [x, y] = (ETIQUETAS as Record<string, number[]>)[codigo];
    assert.ok(x >= 0 && x <= MAPA_ANCHO && y >= 0 && y <= MAPA_ALTO, codigo);
  }
  assert.equal(Object.keys(TRAZOS).length, 32);
  assert.equal(ESTADOS[estadoDe('MX', 'JAL') - 1].nombre, 'Jalisco');
  assert.equal(ESTADOS[estadoDe('MX', 'DIF') - 1].codigo, 'CMX');
  assert.equal(estadoDe('MX', 'XXX'), 0);
  assert.equal(estadoDe('US', 'CA'), 0);
});

test('el mensaje de ganadores va y viene', () => {
  const porEstado = new Array(33).fill(0);
  porEstado[14] = 3;
  const lista = [{ lugar: 1, apodo: codigoDeApodo('Nopal Valiente 123')!, estado: 14 }, { lugar: 2, apodo: SIN_APODO, estado: 0 }];
  const m = decodificar(codificarGanadores(9, 40, lista, porEstado)) as any;
  assert.deepEqual({ ronda: m.ronda, total: m.total, lista: m.lista, jalisco: m.porEstado[14] }, { ronda: 9, total: 40, lista, jalisco: 3 });
});

test('la lista marca al jugador, nombra "Jugador" a quien no mandó apodo y cuenta los demás', () => {
  const html = htmlListaGanadores({ total: 12, lista: [{ lugar: 1, apodo: codigoDeApodo('Nopal Valiente 123'), estado: estadoDe('MX', 'JAL') }, { lugar: 2, apodo: SIN_APODO, estado: 0 }] }, 1);
  assert.match(html, /Nopal Valiente 123 <span class="ganador-tu">\(tú\)<\/span><span class="ganador-estado"> · Jalisco<\/span>/);
  assert.equal((html.match(/ganador-estado/g) ?? []).length, 1, 'sin dato no se escribe estado');
  assert.match(html, /Jugador/);
  assert.match(html, /y 10 ganadores más/);
  assert.match(htmlListaGanadores({ total: 0, lista: [] }, 0), /Nadie llenó su carta/);
});

test('el mapa colorea los estados con ganadores y lo resume en texto', () => {
  const porEstado = new Array(33).fill(0);
  porEstado[estadoDe('MX', 'JAL')] = 4;
  porEstado[estadoDe('MX', 'YUC')] = 1;
  porEstado[0] = 2;
  const html = htmlMapaGanadores(porEstado);
  assert.equal((html.match(/fill="#B8322A"/g) ?? []).length, 1, 'Jalisco, el de más ganadores, en grana');
  assert.equal((html.match(/fill="#E3A21A"/g) ?? []).length, 1, 'Yucatán en cempasúchil');
  assert.equal((html.match(/class="mapa-cuenta"/g) ?? []).length, 2, 'un frijol por estado con ganadores');
  assert.match(html, /Jalisco 4, Yucatán 1, fuera de México o sin dato 2/);
  assert.equal(htmlMapaGanadores(new Array(33).fill(0)), '', 'sin ganadores no hay mapa');
});

test('la lista muestra solo a los que ganan (el cupo) y cuenta aparte a los que llenaron después', () => {
  const lista = Array.from({ length: 10 }, (_, i) => ({ lugar: i + 1, apodo: SIN_APODO, estado: 0 }));
  const pocos = htmlListaGanadores({ total: 2, lista: lista.slice(0, 2) }, 2, 1);
  assert.equal((pocos.match(/<li/g) ?? []).length, 1, 'con 2 jugadores gana uno');
  assert.match(pocos, /1 jugador llenó su carta después/);
  assert.doesNotMatch(pocos, /\(tú\)/, 'el segundo lugar no aparece como ganador');
  const muchos = htmlListaGanadores({ total: 300, lista }, 0, 50);
  assert.equal((muchos.match(/<li/g) ?? []).length, 10);
  assert.match(muchos, /y 40 ganadores más/);
  assert.match(muchos, /250 jugadores llenaron su carta después/);
  const todos = htmlListaGanadores({ total: 3, lista: lista.slice(0, 3) }, 1, 5);
  assert.doesNotMatch(todos, /después|más/, 'si todos los que llenaron entran en el cupo no hay nada más que decir');
});
