# Runbook de la sala

Una página para saber cómo va el juego en producción y qué hacer cuando algo se ve mal.

## Dónde mirar

- **En vivo:** `npx wrangler tail loteria` muestra los eventos de la sala mientras pasan. Pide haber iniciado sesión con `npx wrangler login`.
- **Historia de 3 días:** panel de Cloudflare → Workers & Pages → `loteria` → Observability → Logs. Filtra por el campo `evento`.

La sala deja dos tipos de evento (`src/motor.ts`, tipo `Evento`). No se registra cada invocación: con miles de jugadores pasaría de los 200,000 eventos diarios gratis.

| Evento | Cuándo | Campos |
| --- | --- | --- |
| `ronda` | Al terminar cada ronda | `ronda`, `jugadores` (conectados al final), `ganadores` (los que entraron en el cupo del 10%), `llenaron` (todos los que llenaron su carta), `descalificados`, `cartas` cantadas, `duracionS`, `cuota` |
| `cuota` (advertencia) | La primera vez en el día que la cuota cruza 70% y 90% | `umbral`, `cuota` |

`cuota` trae lo consumido en el día (UTC): `solicitudes` estimadas, `fraccion` de la cuota diaria y su desglose en `conexiones`, `alarmas`, `consultas` de rondas pasadas, `mensajes` entrantes (cuentan 1 por cada 20) y `rechazos` (entradas negadas por sala llena o por cuota).

Preguntas útiles en Logs:
- ¿Cuánta gente juega? `evento = ronda`, gráfica de `jugadores`.
- ¿Cuántas rondas al día? Cuenta de `evento = ronda`.
- ¿Gana alguien? `ganadores = 0` en muchas rondas seguidas indica rondas sin jugadores reales o un problema con los reclamos.

## Alertas

El plan gratuito no manda avisos solos: la alerta queda en el registro como advertencia. Revisa Logs con filtro de nivel *warn* o deja abierto `wrangler tail`.

| Señal | Qué pasa | Qué hacer |
| --- | --- | --- |
| `cuota`, umbral 0.7 | Se gastó 70% de las 100,000 solicitudes del día | Nada urgente. Si aparece temprano en el día, revisa `rechazos` y `conexiones`: muchas reconexiones o un abuso |
| `cuota`, umbral 0.9 | La sala deja de admitir gente nueva hasta las 00:00 UTC (18:00 de Guadalajara); los conectados terminan | Esperar al reinicio. Si pasa seguido, subir `CARTA_MS` (menos alarmas por hora) o pasar al plan de pago |
| `rechazos` sube sin llegar a 90% | Sala llena: hay `CUPO` (5,000) conectados | Normal en un pico. Se mueve con `CUPO` en `wrangler.jsonc` |
| `descalificados` alto | Mucha falsa lotería | Revisar si es gente tocando de más o un cliente que reclama en falso |
| No hay eventos `ronda` | Nadie conectado (la sala duerme) o la sala no avanza | Abrir el juego: si no empieza la cuenta regresiva, revisar errores en Logs y el último despliegue en GitHub Actions |

## Latencia

La latencia del canto no se mide con jugadores reales. Se mide con la prueba de carga, que conecta con `reloj=1` (`docs/pruebas-de-carga.md`, workflow *Prueba de carga*). Meta: p95 < 500 ms, p99 < 1 s. Cada corrida gasta una solicitud de la cuota por cliente.

## Cambiar algo sin desplegar código

`ESPERA_MS`, `CARTA_MS`, `FIN_MS`, `CUPO` y `CUOTA_DIARIA` están en `vars` de `wrangler.jsonc`. Un cambio ahí, con merge a `main`, se despliega solo.
