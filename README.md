# La Lotería más grande del mundo

Una lotería mexicana en tiempo real para miles de personas a la vez, a pura llena, con baraja verificable y costo de cómputo cero en el plan gratuito de Cloudflare.

Se juega en **https://loteria.mathewlopezg.workers.dev**. Cada cambio que llega a `main` se despliega solo (`.github/workflows/deploy.yml`).

## Estado

El plan completo, con historias de usuario y tareas, está en [docs/plan-de-implementacion.md](docs/plan-de-implementacion.md).

- [x] Especificación técnica y arquitectura en Cloudflare
- [x] Dirección visual: grabado de feria a cuatro tintas
- [x] MVP local: sala en Durable Object, cliente web, frijoles, baraja verificable, bots
- [x] Arte propio, primera versión, de las 54 cartas
- [x] En producción en Cloudflare, con despliegue automático
- [x] Instalable en la pantalla de inicio del teléfono
- [x] Se abre y se juega sin internet, contra jugadores simulados
- [x] Compartir el lugar con una imagen de la carta ganadora
- [x] Límites por conexión contra abuso
- [x] Métricas por ronda y alertas de cuota en Workers Logs ([runbook](docs/runbook.md))
- [ ] Prueba de carga con 5,000 clientes en Cloudflare: 13.6% de conexiones fallidas por investigar (#66)
- [x] Voz del gritón: Óscar del Toro canta cada carta y su frase ([docs/voz.md](docs/voz.md))
- [ ] Turnstile
- [x] Rondas pasadas verificables, guardadas en la propia sala (sin R2)
- [ ] Revisión legal (marcas en el IMPI) y lanzamiento

## Cómo se juega

Una sola sala de lotería en tiempo real. El servidor canta las cartas en un orden al azar que cualquiera puede verificar al terminar la ronda. Tú juegas desde el navegador con la interfaz y las animaciones finales.

## Cómo correrlo

Requisitos: Node 22.18 o más nuevo.

```bash
npm install
npm run dev
```

Abre http://localhost:8787. La primera ronda empieza 10 segundos después de que entra alguien. Se juega a pura llena: cuenta quien llena toda su tabla y grita ¡Lotería!, y cada quien recibe su lugar por orden de llegada. Ganan, con celebración, los primeros lugares que caben en el 10% de los jugadores de la ronda (al menos uno): con 2 jugadores gana el primero; con 500, los primeros 50. El cupo se fija al cantar la primera carta (`cupoDeGanadores` en `public/js/protocolo.js`).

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

### Compartir el lugar

Al terminar una ronda en la que ganaste, la hoja de fin ofrece **Compartir mi lugar** (`public/js/compartir.js`). El teléfono dibuja una imagen vertical (1080 × 1920) con el lugar, la ronda, tu carta, tu apodo y tu estado, y la manda al menú de compartir del teléfono; donde no se pueden compartir archivos, la descarga. La imagen no pasa por el servidor. Sin internet no aparece.

### Encabezados

`public/_headers` pone a todo lo estático una política de seguridad de contenido (solo scripts, estilos y fuentes del propio sitio; nada en línea), `nosniff`, HSTS y demás, y un mes de caché a fuentes e íconos. Por la política, ningún script ni atributo `style` puede ir en línea en el HTML: los estilos que cambian se ponen desde JavaScript con `elemento.style`. `_headers` no entra en la lista del service worker.

### Límites contra abuso

Cada conexión puede mandar hasta 20 mensajes seguidos y recupera uno por segundo. Si vacía la cubeta, manda algo que no se entiende, un mensaje que solo manda la sala o texto en lugar de binario, la sala le cierra la conexión con el código 1008 (`src/motor.ts`). Un jugador de verdad manda unos cuantos mensajes por ronda.

### Métricas

Al terminar cada ronda la sala deja en Workers Logs un evento con jugadores, ganadores, descalificados, duración y la cuota del día, y una advertencia la primera vez que la cuota cruza 70% y 90%. Cómo leerlos y qué hacer con cada alerta: [docs/runbook.md](docs/runbook.md).

La cuota que cuenta la sala incluye conexiones, alarmas (una por carta), consultas de rondas pasadas y mensajes entrantes (1 por cada 20). Con ella decide cerrar la entrada al 90%.

### Cambiar la velocidad

En `wrangler.jsonc`, sección `vars`: `ESPERA_MS` (antes de la ronda), `CARTA_MS` (entre cartas) y `FIN_MS` (pantalla de resultados).

### Sin wrangler

Si tienes [Bun](https://bun.sh), `npm run dev:bun` corre el mismo motor sin Cloudflare. Sirve para iterar rápido; la referencia sigue siendo `npm run dev`.

## Pruebas

```bash
npm test
```

Verifican SHA-256 y ChaCha20 contra vectores de referencia, que la baraja sea una permutación determinista y las reglas de la sala: reclamos válidos, inválidos, repetidos, reconexión y los límites contra abuso.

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
  js/compartir.js  La imagen para presumir el lugar, dibujada en el teléfono
  js/voz.js        La voz del gritón; qué dice en cada momento está en js/voz-logica.js
  voz/             Las líneas grabadas del gritón, en Opus y en MP3
  _headers         Encabezados de seguridad y caché de lo estático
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

- La baraja usa los 54 nombres y el orden de la lotería tradicional, con arte propio en primera versión para las 54; falta la revisión de diseño y la prueba de parecido (#31, #32).
- Una ronda completa dura unos 5 minutos y medio (54 cartas a 6 segundos). Para probar más rápido, baja `CARTA_MS`.
- Una sola sala, sin Turnstile.
- El gritón canta los nombres con una sola lectura: faltan las pasadas B (primera carta) y C (última) del guion; mientras, se usa la A (ver [docs/voz.md](docs/voz.md)).
- Sin R2 (activarlo pide registrar una tarjeta), la sala guarda las últimas 300 rondas, poco más de un día, en su propio almacenamiento (`src/rondas.ts`), y `/verificar` las ofrece. Cada consulta de `/verificar` cuenta como una solicitud a la sala en la cuota diaria. Con el binding `RONDAS` de R2 se guardan todas y se leen sin pasar por la sala.
- Sin internet se juega solo contra jugadores simulados: varios teléfonos no pueden jugar juntos sin la sala en línea. Para eso, en una misma red Wi-Fi, está `npm run dev:telefono`.
