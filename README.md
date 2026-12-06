# La Lotería más grande del mundo

Una lotería mexicana en tiempo real para miles de personas a la vez, a pura llena, con baraja verificable y costo de cómputo cero en el plan gratuito de Cloudflare.

## Estado

El plan completo, con historias de usuario y tareas, está en [docs/plan-de-implementacion.md](docs/plan-de-implementacion.md).

- [x] Especificación técnica y arquitectura en Cloudflare
- [x] Dirección visual: grabado de feria a cuatro tintas
- [x] MVP local: sala en Durable Object, cliente web, frijoles, baraja verificable, bots
- [ ] Arte de las 39 cartas que faltan
- [ ] Fase 0: prueba de carga con 5,000 clientes y medición de cuotas gratuitas
- [x] Instalable en la pantalla de inicio del teléfono
- [x] Se abre y se juega sin internet, contra jugadores simulados
- [ ] Audio del gritón, Turnstile
- [ ] Revisión legal (marcas en el IMPI) y lanzamiento

## MVP local

Una sola sala de lotería en tiempo real. El servidor canta las cartas en un orden al azar que cualquiera puede verificar al terminar la ronda. Tú juegas desde el navegador con la interfaz y las animaciones finales.

## Cómo correrlo

Requisitos: Node 22.18 o más nuevo.

```bash
npm install
npm run dev
```

Abre http://localhost:8787. La primera ronda empieza 10 segundos después de que entra alguien. Se juega a pura llena: solo gana quien llena toda su tabla.

`npm run dev` levanta el Worker y el Durable Object con `wrangler dev`, que usa el mismo runtime de Cloudflare que producción. No hace falta cuenta de Cloudflare para correrlo en local.

### Jugar contra otros

En otra terminal:

```bash
npm run bots -- 30
```

Conecta 30 jugadores simulados que marcan con distintos reflejos y gritan "¡Lotería!" cuando llenan su tabla.

### Prueba de carga

```bash
npm run carga -- 5000 --escenario=entrada
```

Simula miles de jugadores y mide latencia, reclamos y cuota. Detalles y resultados en [docs/pruebas-de-carga.md](docs/pruebas-de-carga.md).

### Probar en tu teléfono

```bash
npm run dev:telefono
```

Abre `http://<IP de tu laptop>:8787` desde el teléfono, en la misma red Wi-Fi.

### En la pantalla de inicio

El juego se puede agregar a la pantalla de inicio del teléfono y se abre a pantalla completa, como una app. `public/manifest.webmanifest` lo describe, y al terminar cada ronda la hoja de resultados explica cómo agregarlo (`public/js/instalar.js`): en Android con un botón, en iPhone diciendo dónde tocar en Safari. El aviso no sale en computadora, si ya está instalado o si alguien lo cerró.

Los íconos son el arte de El Corazón. Los dibuja `node scripts/iconos.mjs`; hay que correrlo otra vez si cambia esa carta y subir los PNG que escribe.

### Sin internet

La primera vez que se abre con internet, el service worker (`public/sw.js`) guarda el juego entero en el teléfono, fuentes incluidas. Con internet siempre pide todo a la red primero, así que nunca se queda con una versión vieja; sin internet usa lo guardado.

Se juega contra 10 jugadores simulados, cada uno con su carta al azar. Hay tres maneras de llegar:

- **El menú** (botón ☰ de la barra): *Dónde juegas* → *Sin internet*, aunque haya conexión. La elección se recuerda al volver a abrir el juego.
- **Sin red al abrir**: empieza solo una partida en el teléfono.
- **Se cae la red a media ronda**: el aviso de conexión ofrece **Jugar sin internet**. En ese caso, al terminar cada ronda, si ya volvió la red, la hoja de fin ofrece **Ir a la sala**.

En el mismo menú, *Velocidad sin internet* cambia la dificultad (`public/js/velocidades.js`): **Tranquila**, una carta cada 6 s como en la sala; **Normal**, cada 4 s; **Rápida**, cada 2 s. En las más rápidas los simulados también marcan y gritan antes. Cambiar la velocidad a media partida empieza una nueva.

La partida sin internet corre el mismo motor de la sala (`src/motor.ts`) dentro del navegador (`public/js/sala-local.js`), con jugadores simulados que usan el mismo código que `npm run bots` (`public/js/bot.js`). Como la baraja la revuelve el propio teléfono, al final no se muestra la comprobación de la baraja.

`scripts/construir.mjs` compila el motor para el navegador y escribe la lista de archivos que guarda el service worker, en `public/generado/` (no va en el repositorio). Lo corren solos `npm run dev`, `npm run deploy` y `npm test`; a mano es `npm run construir`.

Para probarlo en local: abre el juego una vez, y luego en las herramientas de desarrollo del navegador marca la red como *Offline* y recarga.

### Cambiar la velocidad

En `wrangler.jsonc`, sección `vars`: `ESPERA_MS` (antes de la ronda), `CARTA_MS` (entre cartas) y `FIN_MS` (pantalla de resultados).

### Sin wrangler

Si tienes [Bun](https://bun.sh), `npm run dev:bun` corre el mismo motor sin Cloudflare. Sirve para iterar rápido; la referencia sigue siendo `npm run dev`.

## Pruebas

```bash
npm test
```

Verifican SHA-256 y ChaCha20 contra vectores de referencia, que la baraja sea una permutación determinista y las reglas de la sala: reclamos válidos, inválidos, repetidos y reconexión.

## Cómo está armado

```
public/            Lo que ve el jugador (estático, sin compilar)
  js/baraja.js     SHA-256, ChaCha20 y Fisher-Yates. Lo usan servidor y navegador
  js/protocolo.js  Mensajes binarios y figuras. Lo usan servidor, navegador y bots
  js/cartas.js     Nombres tradicionales y arte propio de las cartas, en SVG
  js/app.js        El juego en el navegador
  js/sala-local.js La sala sin internet: el motor y jugadores simulados en el teléfono
  js/bot.js        Un jugador simulado. Lo usan la sala sin internet y scripts/bots.mjs
  js/velocidades.js  Cuántos simulados y las velocidades del juego sin internet
  sw.js            Service worker: guarda el juego para abrirlo sin internet
  fuentes/         Alfa Slab One y Atkinson Hyperlegible, con sus licencias (OFL)
  generado/        Lo escribe scripts/construir.mjs; no va en el repositorio
src/
  motor.ts         Reglas de la sala, independiente del runtime
  sala.ts          Adaptador a Durable Object con WebSockets hibernables y alarmas
  worker.ts        Entrada: manda /ws a la sala
dev/servidor-bun.ts  El mismo motor con Bun
scripts/bots.mjs     Jugadores simulados
scripts/construir.mjs  Motor para el navegador y lista de archivos del service worker
test/                Pruebas con node:test
```

**Baraja verificable.** Al empezar cada ronda la sala genera una semilla de 32 bytes y publica solo su SHA-256 (la huella). Las cartas salen de revolver con Fisher-Yates usando ChaCha20 con esa semilla. Al final se revela la semilla y cada navegador repite el cálculo: si la huella o el orden no coinciden, lo dice.

**Tablas sin guardar.** La tabla de cada jugador sale de `SHA-256(token + ronda)`. La sala no guarda tablas: las recalcula cuando hace falta, también después de hibernar.

**Mensajes.** Binarios y pequeños. Una carta cantada pesa 6 bytes. El navegador solo grita "¡Lotería!" cuando su tabla ya cumple la figura, para no gastar cuota con reclamos inútiles. La sala valida contra las cartas que de verdad salieron.

**Sala dormida.** Si no queda nadie conectado, la alarma no se reprograma y el objeto se duerme. La siguiente persona que entra arranca una ronda nueva.

## Límites de esta versión

- La baraja usa los 54 nombres y el orden de la lotería tradicional, con arte propio. Por ahora 15 cartas tienen dibujo; las demás se ven con su número y la leyenda "arte pendiente".
- Una ronda completa dura unos 5 minutos y medio (54 cartas a 6 segundos). Para probar más rápido, baja `CARTA_MS`.
- Una sola sala, sin Turnstile y sin la voz del gritón.
- Sin internet se juega solo contra jugadores simulados: varios teléfonos no pueden jugar juntos sin la sala en línea. Para eso, en una misma red Wi-Fi, está `npm run dev:telefono`.
