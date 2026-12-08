import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archivoCompartir, mensajeCompartir, textoLugar } from '../public/js/compartir-logica.js';

test('el lugar se dice como en voz alta', () => {
  assert.equal(textoLugar(1), 'primer lugar');
  assert.equal(textoLugar(3), 'tercer lugar');
  assert.equal(textoLugar(10), 'décimo lugar');
  assert.equal(textoLugar(11), 'lugar 11');
  assert.equal(textoLugar(4321), 'lugar 4321');
});

test('el mensaje lleva lugar, ronda y la dirección del juego', () => {
  const m = mensajeCompartir({ lugar: 2, ronda: 815, url: 'https://loteria.example' });
  assert.equal(m, 'Llené mi carta en segundo lugar de la ronda 815 de la Lotería. ¿Me ganas? https://loteria.example');
});

test('el archivo se llama por ronda y lugar', () => {
  assert.equal(archivoCompartir(815, 2), 'loteria-ronda-815-lugar-2.png');
});
