import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { mostrarAvisoInstalar, plataformaInstalacion } from '../public/js/instalar-logica.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

test('plataformaInstalacion reconoce cada caso', () => {
  assert.equal(plataformaInstalacion({ userAgent: IPHONE }), 'ios');
  assert.equal(plataformaInstalacion({ userAgent: ANDROID }), 'android');
  assert.equal(plataformaInstalacion({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 0 }), 'otra');
  // iPadOS se presenta como Mac, pero con pantalla táctil.
  assert.equal(plataformaInstalacion({ userAgent: MAC, platform: 'MacIntel', maxTouchPoints: 5 }), 'ios');
  assert.equal(plataformaInstalacion({ userAgent: IPHONE, standalone: true }), 'instalada');
  assert.equal(plataformaInstalacion(), 'otra');
});

test('el aviso solo aparece donde se puede instalar y no se ha cerrado', () => {
  assert.equal(mostrarAvisoInstalar({ plataforma: 'ios', cerrado: false, hayOferta: false }), true);
  assert.equal(mostrarAvisoInstalar({ plataforma: 'ios', cerrado: true, hayOferta: false }), false);
  assert.equal(mostrarAvisoInstalar({ plataforma: 'android', cerrado: false, hayOferta: false }), false);
  assert.equal(mostrarAvisoInstalar({ plataforma: 'android', cerrado: false, hayOferta: true }), true);
  assert.equal(mostrarAvisoInstalar({ plataforma: 'instalada', cerrado: false, hayOferta: true }), false);
  assert.equal(mostrarAvisoInstalar({ plataforma: 'otra', cerrado: false, hayOferta: true }), false);
});

test('el manifiesto apunta a íconos que existen y abre a pantalla completa', () => {
  const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  assert.ok(m.icons.some((i: any) => i.sizes === '192x192'));
  assert.ok(m.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(m.icons.some((i: any) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(existsSync(`public${i.src}`), `falta ${i.src}`);
  const html = readFileSync('public/index.html', 'utf8');
  assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
  const touch = html.match(/rel="apple-touch-icon" href="([^"]+)"/);
  assert.ok(touch && existsSync(`public${touch[1]}`));
});
