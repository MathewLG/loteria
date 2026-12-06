// Jugadores simulados para que la sala no se sienta vacía y para ver el ranking.
// Uso: npm run bots -- 50          (50 bots contra http://localhost:8787)
//      SALA=ws://192.168.1.20:8787/ws npm run bots -- 200
// El comportamiento de cada bot vive en public/js/bot.js; el modo sin internet usa el mismo.

import { T, decodificar } from '../public/js/protocolo.js';
import { aHex } from '../public/js/baraja.js';
import { crearBot as cerebro } from '../public/js/bot.js';

const N = Number.parseInt(process.argv[2] ?? '20', 10);
const URL_SALA = process.env.SALA ?? 'ws://localhost:8787/ws';
const azar = (min, max) => min + Math.random() * (max - min);

function crearBot(numero) {
  const token = aHex(crypto.getRandomValues(new Uint8Array(16)));
  let ws;
  const bot = cerebro({
    enviar: (datos) => { if (ws.readyState === WebSocket.OPEN) ws.send(datos); },
    alGanar: (lugar) => console.log(`  bot ${String(numero).padStart(3)} gritó ¡Lotería! y quedó en el lugar ${lugar}`),
  });

  const conectar = () => {
    ws = new WebSocket(`${URL_SALA}?t=${token}${bot.vuelta()}`);
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('message', (evento) => {
      const m = decodificar(evento.data);
      if (!m) return;
      bot.recibir(m);
      if (m.tipo === T.FIN && numero === 0) {
        console.log(`Ronda ${m.ronda} terminada: ${m.ganadores} ganadores. Semilla revelada ${aHex(m.semilla).slice(0, 16)}…`);
      }
    });
    ws.addEventListener('close', () => setTimeout(conectar, azar(1000, 3000)));
    ws.addEventListener('error', () => {});
  };
  conectar();
}

console.log(`Conectando ${N} bots a ${URL_SALA}…`);
for (let i = 0; i < N; i++) setTimeout(() => crearBot(i), i * 15);
