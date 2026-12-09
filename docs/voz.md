# Voz del gritón

El gritón canta cada carta con la voz de Oscar del Toro. Las líneas salen del *Guion de grabación de voz* v1.0 (22 de noviembre de 2026): 126 líneas en 5 bloques. Cada línea tiene un identificador que no cambia (`CAR-07-A`, `FRA-30-1`, `JUE-04`), y ese identificador es el nombre de su archivo.

## Archivos

- `public/voz/<ID>.opus` y `public/voz/<ID>.mp3`: la misma toma en dos formatos. Opus pesa menos; MP3 es para Safari en iPhone, que no siempre decodifica Opus con Web Audio. El juego prueba Opus una vez y, si falla, usa MP3 el resto de la visita.
- `public/js/voz-lineas.js`: el texto de cada línea según el guion y la duración de su archivo.
- `public/js/voz-logica.js`: qué se dice en cada momento. Lógica pura, probada en `test/voz.test.ts`.
- `public/js/voz.js`: baja, decodifica y reproduce las líneas por el bus de voz de `audio.js`.

Los archivos de voz no entran en la lista que el service worker guarda al instalarse (cada teléfono usa un solo formato). La primera vez que suena el gritón, `voz.js` baja todas las líneas del formato que sirve en ese teléfono y el service worker las guarda; desde ahí la voz funciona sin internet.

## Cómo se prepararon

La sesión llegó como un solo WAV de 45 minutos (48 kHz, 24 bits, los dos canales iguales) con varias tomas por línea. Las tomas se separaron por silencios, se transcribieron con Whisper y se emparejaron con el guion. En cada línea se eligió la toma más reciente que dice el texto completo y cabe en su duración máxima; luego se revisaron todas al oído. Cada toma se recortó en mono, con 30 ms de aire antes y 80 ms después, se igualó su volumen (voz a −20 dBFS RMS, picos por debajo de −1 dBFS) y se exportó a Opus 40 kbps y a MP3 56 kbps.

Las tomas no elegidas se conservan fuera del repositorio, con el guion, por si alguna funciona mejor al probar el juego.

## Cuándo habla

| Momento | Líneas |
|---|---|
| Abre la espera entre rondas | `INI-03` Nueva ronda, `INI-05` Gana quien llene toda su carta |
| Elige carta | `INI-07` (la de siempre) o `INI-08` (cambió) |
| Entra con la ronda empezada | `INI-09` |
| Primera carta | `INI-01` o `INI-02` (se alternan por ronda) + nombre `-B` |
| Carta en medio de la ronda | nombre `-A` + la frase que se ve en pantalla, si cabe |
| Última carta | `JUE-01` + nombre `-C` |
| Presiona ¡Lotería! y la sala tarda | `JUE-02` |
| Falsa lotería | `JUE-03` |
| Alguien llena su carta | `GRI-01` o `GRI-02`, una vez por ronda |
| Gana | `JUE-05` |
| Termina la ronda | `JUE-04` + `JUE-05`, `JUE-06` o `JUE-07`, y `JUE-08` si la baraja se verificó |
| Tira todos los frijoles | `JUE-09` |

La frase de la carta solo se canta si cabe antes de la siguiente carta. A velocidad tranquila (6 s) casi siempre cabe; a velocidad rápida (2 s) se canta solo el nombre. `INI-06` (Pura llena) está grabada pero el juego no la usa.

## Pendientes

- **Pasadas B y C de los nombres.** El guion pide tres lecturas de cada nombre: A en medio de la ronda, B como primera carta y C como última. La sesión trae una sola pasada, así que por ahora las tres usan la A. Cuando lleguen, basta con agregar `CAR-NN-B` y `CAR-NN-C` a `public/voz/` y a `voz-lineas.js`: el juego las toma solas.
- **FRA-18-1** (El Violoncello) dura 4.4 s; el máximo del guion es 4 s. Solo se canta cuando cabe.
- **Cesión de derechos** de la grabación por escrito, para la revisión legal.

## Cambiar una toma

1. Recorta la toma nueva igual que las demás y expórtala a `public/voz/<ID>.opus` y `public/voz/<ID>.mp3`.
2. Actualiza la duración `s` de esa línea en `public/js/voz-lineas.js` (`ffprobe -v error -show_entries format=duration -of csv=p=0 public/voz/<ID>.opus`).
3. Corre `npm test`: revisa que cada línea tenga sus dos archivos y que las frases coincidan con `versos.js`.
