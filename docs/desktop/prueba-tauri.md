# Prueba previa de Tauri 2 en el Mac

Resultados de la [incidencia #49](https://github.com/dojicharts/doji/issues/49), la prueba previa de la fase 3 de [`PENDIENTES.md`](../../PENDIENTES.md). Es un experimento aislado en [`experimentos/tauri/`](../../experimentos/tauri): una app mínima de Tauri 2 que comprueba, antes de mover ningún código, lo que da por hecho el plan de escritorio (fases 3 y 4). No es la app.

Desde la [incidencia #50](https://github.com/dojicharts/doji/issues/50), los módulos de `server/` que aquí se citan están en `packages/core/` (`atomicWrite` en `server/node/`; `alertStream`, `index`, `serverEnv` y `streamRoute` siguen en `server/`). Desde la [incidencia #51](https://github.com/dojicharts/doji/issues/51), `src/` habla con doji por el cliente de `src/api/`, que además de por HTTP funciona en el mismo proceso. Desde la [incidencia #53](https://github.com/dojicharts/doji/issues/53), `server/`, `src/` y `shared/` son `apps/server/`, `packages/ui/` y `packages/shared/`. Los resultados quedan como se midieron.

## Resumen

**Lo que el plan daba por hecho y falla o queda a medias** (primero, con su alternativa):

1. **Vigilar alertas con la ventana oculta desde JavaScript no es fiable.** Al cerrar la ventana, el temporizador de JS baja de ~300 a ~60 vueltas por minuto desde el primer minuto (WebKit lo frena a una vuelta por segundo). Con el WebSocket del webview, entre 7 y 8 minutos después de ocultar la ventana todo el JavaScript de la página se congela (dos de dos pruebas); en una no despertó hasta que se volvió a mostrar la ventana, y en la otra despertó sin mostrarla por una causa que no se conoce (ver el apartado 3). Con el WebSocket del plugin de Tauri no se congeló en 15 minutos (una prueba), pero no hay garantía. **Alternativa:** la vigilancia de alertas va en Rust (como ya prevé la fase 4), con el WebSocket y el temporizador en la parte nativa; el webview solo pinta.
2. **`createYahooSummary` (cookie `A3` + crumb) no se puede reutilizar tal cual.** El cliente HTTP de Tauri guarda las cookies en un tarro nativo, que persiste en disco entre arranques y añade la cookie por su cuenta; `Set-Cookie` solo llega a JS cuando Yahoo la manda (la primera vez), y el plugin descarta la cabecera `Cookie` puesta a mano. **Alternativa:** un puerto «sesión de Yahoo» cuyo adaptador de Tauri deja el tarro de cookies al cliente nativo; la sesión funciona así (`crumb=ok quoteSummary=200`).
3. **`decodeTick` no funciona en el webview sin un apaño:** usa `Buffer.from` (`ReferenceError: Can't find variable: Buffer`), y `createYahooStream` se traga ese error, así que simplemente no llegarían ticks. **Alternativa:** decodificar base64 sin Node (cambio pequeño, a hacer en la fase 3).
4. **No hay captura de la ventana real:** la terminal no tiene permiso de «Grabación de pantalla», no se tocó ningún ajuste y se decidió dejarla fuera. Ver el apartado «Captura».

**Lo que funciona:**

| # | Comprobación | Resultado |
|---|---|---|
| 1 | Histórico de AAPL con el cliente HTTP de Tauri, sin servidor | **Funciona.** `status=200 bars=11583 first=1980-12-12 last=2026-11-27`, ~0,55 s. Mismas URL, cabeceras y reintentos que `server/`, porque se importa `createYahooProvider` sin cambios |
| 1 | Gráfico con lightweight-charts | Funciona (se dibuja y el log marca `history-drawn`); sin captura, ver «Captura» |
| 2 | WebSocket de Yahoo con `AAPL`, `EURUSD=X` y `BTC-USD` | **Funciona** con el plugin y con el `WebSocket` del webview (Yahoo acepta `Origin: tauri://localhost`). BTC-USD ~12 ticks por minuto; domingo: AAPL y EURUSD=X casi mudos (1–2 ticks en 20 min) |
| 3 | Ventana oculta 15 minutos | **A medias**, ver el punto 1 de arriba. El icono de la barra de menús se crea sin error (no se vio), y el temporizador de Rust y el WebSocket siguen vivos; JS frenado |
| 4 | Vuelta en local para Google (falso) | **Funciona:** el navegador del sistema abre la página falsa, la app recibe `GET /oauth/google` en `127.0.0.1:<puerto libre>`, comprueba el `state`, rechaza uno cambiado y manda mostrar la ventana (`window:shown`); que quede delante solo se comprobó con `SPIKE_SHOW_AFTER_S` (`lsappinfo front`), no tras la vuelta con el navegador delante |
| 5 | Reutilización | `shared/rsi.ts` y los módulos de `server/` que no usan Node (`provider/yahoo.ts`, `provider/yahooStream.ts`, `provider/pricing.ts`, `net.ts`) se importan **sin cambios**. Lo demás de `server/` y `src/` está atado a Node y a `/api/…` |
| – | Tamaño | **5,8 MiB** la `.app` (3,1 MiB comprimida), bastante por debajo de los «~10–20 MB» de la decisión |

## Con qué se probó

- **Mac:** macOS 26.5.1, arm64 (Apple Silicon), solo con las Command Line Tools (sin Xcode).
- **Herramientas:** Rust 1.100.1 (edición 2024); Node 26.13.1 por `npx` (el global es el 22 y no se tocó).
- **Tauri:** `tauri` 2.13.0 (con `wry` 0.58.2 y `tao` 0.38.0), `tauri-plugin-http` 2.9.0 (feature `cookies`), `tauri-plugin-websocket` 2.5.0, `tauri-plugin-opener` 2.7.3, `@tauri-apps/api` y `@tauri-apps/cli` 2.13.0.
- **Frontend:** TypeScript 7.0.2, Vite 8.4.0, `lightweight-charts` 5.3.0 (la misma que doji), sin React. `@types/node` 26.6.11 solo sirve para que `tsc` acepte el `Buffer` de `pricing.ts`.
- **Perfil de compilación** (el de tamaño que recomienda Tauri): `codegen-units = 1`, `lto = true`, `opt-level = "s"`, `panic = "abort"`, `strip = true`. Con el perfil por defecto el binario sería mayor; no se midió.
- **Fecha:** domingo 29/11/2026, con la bolsa y las divisas cerradas. Las criptomonedas cotizan siempre, así que BTC-USD es la prueba de que el stream se mueve.
- **Compilación:** `tauri build --bundles app`, sin firmar ni notarizar. Cada `.app` se lanzó con `target/release/.../doji-spike`.
- **Cómo se manejó:** no pude pulsar en la interfaz (haría falta el permiso de Accesibilidad), así que el binario lee estas variables de entorno, solo para la prueba: `SPIKE_WS_MODE` (`plugin` o `webview`), `SPIKE_AUTO_OAUTH` (segundos hasta pulsar el botón de Google), `SPIKE_CLOSE_AFTER_S` (cierra la ventana por el mismo camino que el botón rojo: `CloseRequested`) y `SPIKE_SHOW_AFTER_S` (llama a la misma función que «Mostrar» de la barra de menús). La vuelta de Google se completó con `curl` a la misma dirección a la que apunta el enlace «Permitir»; no se hizo clic en el navegador.
- Los registros salen de `~/Library/Logs/io.github.dojicharts.dojispike/spike.log`. Los extractos de abajo vienen de tres ejecuciones, y cada bloque dice la suya (la del plugin, la de la sonda de `createYahooSummary` y la del webview); `rust:start` se imprime antes de que exista el archivo y se lee de la salida estándar.

## 1. Histórico, con el cliente HTTP de Tauri

`history.ts` crea `createYahooProvider` (importado de `server/provider/yahoo.ts` sin cambios) con `withTimeout(fetch, 8000)` (`server/net.ts`, también sin cambios) y el `fetch` de `@tauri-apps/plugin-http`. La URL, `User-Agent: Mozilla/5.0` y el reintento ante 429 son los de `server/`; el 429 no se provocó. Extracto de la ejecución del plugin (12:25):

```
12:25:08.233 decode: sin apaño -> ReferenceError: Can't find variable: Buffer
12:25:08.238 decode: con apaño -> {"symbol":"BTC-USD","price":60316.13,"change":-2506.492,...,"session":"regular","volume":36818890752}
12:25:08.784 history: status=200 bars=11583 first=1980-12-12 last=2026-11-27 ms=554
12:25:08.797 js:history-drawn 1795951508796
12:25:08.802 reuse: shared/rsi.ts sin cambios -> RSI 14 de AAPL = 60.20
```

- Funciona sin servidor y sin tocar la cabecera `Origin`: no hizo falta el plan B (comando de Rust con `reqwest`).
- La última vela es la del viernes 27/11/2026 y el RSI 14 sale de `shared/rsi.ts` tal cual.
- Sin captura de la ventana: ver «Captura» más abajo.

### Sesión con cookie y crumb

Extracto de la ejecución de la sonda de `createYahooSummary` (12:46):

```
12:46:18.035 crumb: fc=404 getcrumb=200 crumb=ok quoteSummary=200
12:46:18.041 set-cookie visible en JS: no
12:46:18.071 crumb-reuse: fc.yahoo.com/ status=404 getSetCookie=function
12:46:18.076 crumb-reuse: createYahooSummary sin cambios -> FALLA no_cookie
```

- Con el tarro de cookies nativo (feature `cookies` de `tauri-plugin-http`) la sesión funciona: `getcrumb` devuelve el crumb y `quoteSummary` de AAPL da 200, sin poner ninguna cabecera `Cookie` desde JS. `fc.yahoo.com` contesta un 404 que no importa.
- `set-cookie` fue visible en JS solo en la primera ejecución de todas (con el tarro vacío) y en las seis siguientes no. Comprobado en el código del plugin (2.9.0): guarda el tarro en `.cookies`, en la carpeta de caché de la app; lo escribe en cuanto llega una cookie y otra vez al salir, y lo carga al arrancar. Deducido, sin comprobar (no se repitió con el archivo borrado): que desde la segunda ejecución la petición ya lleve `A3` y Yahoo no vuelva a mandar `Set-Cookie`. La sesión de Yahoo sobrevive entonces a los reinicios y vive en esa carpeta.
- Por eso `createYahooSummary` (que en cada arranque espera una `Set-Cookie` y pone `Cookie` a mano) falla con `no_cookie` en cuanto el tarro ya tiene la cookie. Además, el plugin descarta la cabecera `Cookie` por «prohibida» según la norma de `fetch`, salvo con su feature `unsafe-headers`, que no se probó.

## 2. Precios en vivo

`stream.ts` usa `createYahooStream` (de `server/provider/yahooStream.ts`, sin cambios) con dos adaptadores intercambiables a `SocketLike`: el del plugin (`@tauri-apps/plugin-websocket`) y el `WebSocket` del webview. El adaptador cuenta los `subscribe`, que son el latido de 15 s. Extracto de la ejecución del plugin (12:26):

```
12:26:09.121 ws(plugin): opens=1 closes=0 errors=0 subscribes=4 AAPL=1 EURUSD=X=0 BTC-USD=12 lastBTC=58698.91
```

- **Plugin:** 1 apertura, 0 cortes y 0 errores en 19 minutos (`BTC-USD=229` ticks, `AAPL=2`, `EURUSD=X=1`).
- **Webview:** también conecta y recibe (`BTC-USD=12` el primer minuto; `AAPL` y `EURUSD=X` con 0 o 1 tick en ese minuto). Yahoo acepta el `Origin: tauri://localhost`.
- Domingo: AAPL y EURUSD=X solo mandan algún tick suelto (probablemente el último precio al suscribirse); hay que **repetirlo entre semana con la bolsa abierta**.

## 3. Ventana oculta

El botón rojo hace `prevent_close()` + `hide()` y la app queda en la barra de menús (icono creado sin errores; ver «Captura» y «Solo probado en el Mac»). Se registra un `js-timer` (un `setInterval` de 200 ms), un `rust-timer` (un hilo de 1 s) y el WebSocket, un resumen por minuto. Se mantuvo el Mac despierto con `caffeinate -i`.

**WebSocket del plugin** (cerrada a las 12:27:08, mostrada a las 12:42:45 por la vuelta de Google falsa):

| Hora | Tramo | rust-timer (vueltas / hueco máx. ms) | js-timer (vueltas / hueco máx. ms) | WebSocket (aperturas/cierres/errores · latidos · ticks acumulados) |
|---|---|---|---|---|
| 12:26 | visible | 60 / 1005 | 294 / 205 (visible) | 1/0/0 · subs 4 · BTC 12 · AAPL 1 · EURUSD 0 |
| 12:27 | oculta | 120 / 1013 | 291 / 580 (hidden) | 1/0/0 · subs 8 · BTC 24 · AAPL 1 · EURUSD 0 |
| 12:28 | oculta | 180 / 1010 | 60 / 1099 (hidden) | 1/0/0 · subs 12 · BTC 36 · AAPL 1 · EURUSD 0 |
| 12:29 | oculta | 240 / 1010 | 60 / 1099 (hidden) | 1/0/0 · subs 16 · BTC 48 · AAPL 1 · EURUSD 0 |
| 12:30 | oculta | 300 / 1014 | 60 / 1099 (hidden) | 1/0/0 · subs 20 · BTC 60 · AAPL 1 · EURUSD 0 |
| 12:31 | oculta | 360 / 1006 | 60 / 1099 (hidden) | 1/0/0 · subs 24 · BTC 72 · AAPL 1 · EURUSD 0 |
| 12:32 | oculta | 420 / 1010 | 61 / 1098 (hidden) | 1/0/0 · subs 27 · BTC 84 · AAPL 1 · EURUSD 0 |
| 12:33 | oculta | 480 / 1005 | 61 / 1102 (hidden) | 1/0/0 · subs 31 · BTC 96 · AAPL 1 · EURUSD 0 |
| 12:34 | oculta | 540 / 1010 | 61 / 1100 (hidden) | 1/0/0 · subs 35 · BTC 108 · AAPL 1 · EURUSD 0 |
| 12:35 | oculta | 600 / 1006 | 61 / 1099 (hidden) | 1/0/0 · subs 39 · BTC 120 · AAPL 1 · EURUSD 0 |
| 12:36 | oculta | 660 / 1015 | 55 / 3203 (hidden) | 1/0/0 · subs 43 · BTC 133 · AAPL 1 · EURUSD 0 |
| 12:37 | oculta | 720 / 1013 | 58 / 2379 (hidden) | 1/0/0 · subs 46 · BTC 145 · AAPL 1 · EURUSD 0 |
| 12:38 | oculta | 780 / 1009 | 58 / 2476 (hidden) | 1/0/0 · subs 50 · BTC 157 · AAPL 1 · EURUSD 0 |
| 12:39 | oculta | 840 / 1014 | 59 / 2440 (hidden) | 1/0/0 · subs 54 · BTC 169 · AAPL 1 · EURUSD 1 |
| 12:40 | oculta | 900 / 1011 | 59 / 2505 (hidden) | 1/0/0 · subs 58 · BTC 181 · AAPL 1 · EURUSD 1 |
| 12:41 | oculta | 960 / 1012 | 61 / 1689 (hidden) | 1/0/0 · subs 62 · BTC 193 · AAPL 2 · EURUSD 1 |
| 12:42 | oculta | 1020 / 1015 | 60 / 2575 (hidden) | 1/0/0 · subs 65 · BTC 206 · AAPL 2 · EURUSD 1 |
| 12:43 | visible otra vez | 1080 / 1012 | 197 / 1805 (visible) | 1/0/0 · subs 69 · BTC 217 · AAPL 2 · EURUSD 1 |
| 12:44 | visible otra vez | 1140 / 1014 | 294 / 205 (visible) | 1/0/0 · subs 73 · BTC 229 · AAPL 2 · EURUSD 1 |

- `rust-timer`: ~60 vueltas por minuto y hueco máximo de ~1,01 s, siempre. Sin freno.
- `js-timer`: de ~294 vueltas por minuto con la ventana visible a **60**, con hueco de ~1,1 s (WebKit lo lleva a una vuelta por segundo). Desde el minuto 9 oculta el hueco sube a 2–3 s.
- WebSocket: sin cortes; BTC sigue a ~12 ticks por minuto y los latidos (`subs`) siguen cada ~15 s.
- Al mostrarla, el JS vuelve a ~294 vueltas por minuto.

**WebSocket del webview** (cerrada a las 13:23:10, mostrada a las 13:38:10 con `SPIKE_SHOW_AFTER_S`). Es la repetición con el otro modo que pedía el plan:

| Hora | Tramo | rust-timer (vueltas / hueco máx. ms) | js-timer (vueltas / hueco máx. ms) | WebSocket (aperturas/cierres/errores · latidos · ticks acumulados) |
|---|---|---|---|---|
| 13:22 | visible | 60 / 1005 | 294 / 205 (visible) | 1/0/0 · subs 4 · BTC 12 · AAPL 0 · EURUSD 0 |
| 13:23 | oculta | 120 / 1010 | 290 / 953 (hidden) | 1/0/0 · subs 8 · BTC 24 · AAPL 0 · EURUSD 0 |
| 13:24 | oculta | 180 / 1013 | 60 / 1091 (hidden) | 1/0/0 · subs 12 · BTC 36 · AAPL 0 · EURUSD 1 |
| 13:25 | oculta | 240 / 1017 | 60 / 1094 (hidden) | 1/0/0 · subs 16 · BTC 48 · AAPL 0 · EURUSD 1 |
| 13:26 | oculta | 300 / 1013 | 60 / 1095 (hidden) | 1/0/0 · subs 20 · BTC 60 · AAPL 1 · EURUSD 1 |
| 13:27 | oculta | 360 / 1016 | 60 / 1095 (hidden) | 1/0/0 · subs 24 · BTC 72 · AAPL 1 · EURUSD 1 |
| 13:28 | oculta | 420 / 1014 | 60 / 1084 (hidden) | 1/0/0 · subs 27 · BTC 84 · AAPL 1 · EURUSD 1 |
| 13:29 | oculta | 480 / 1020 | 61 / 1074 (hidden) | 1/0/0 · subs 31 · BTC 96 · AAPL 1 · EURUSD 1 |
| 13:30 | oculta | 540 / 1012 | 61 / 1097 (hidden) | 1/0/0 · subs 35 · BTC 108 · AAPL 1 · EURUSD 1 |
| 13:31 | oculta | 600 / 1015 |  |  |
| 13:32 | oculta | 660 / 1014 |  |  |
| 13:33 | oculta | 720 / 1013 |  |  |
| 13:34 | oculta | 780 / 1014 |  |  |
| 13:35 | oculta | 840 / 1006 |  |  |
| 13:36 | oculta | 900 / 1015 |  |  |
| 13:37 | oculta | 960 / 1018 |  |  |
| 13:38 | visible otra vez | 1020 / 1013 | 61 / 1091 (hidden) | 1/0/0 · subs 39 · BTC 120 · AAPL 1 · EURUSD 1 |
| 13:39 | visible otra vez | 1080 / 1011 | 295 / 415807 (visible) | 1/0/0 · subs 43 · BTC 215 · AAPL 1 · EURUSD 2 |
| 13:40 | visible otra vez | 1140 / 1011 | 294 / 205 (visible) | 1/0/0 · subs 47 · BTC 227 · AAPL 1 · EURUSD 2 |

- **Entre 7 y 8 minutos después de ocultarla, todo el JavaScript de la página se congela:** la última línea de `js-timer` y de `ws(webview)` es de las 13:30:14 (7 min 4 s tras ocultarla) y no hay más hasta las 13:38 (el minuto que resume esa línea aún corrió con normalidad, así que la parada fue hacia las 13:31), mientras `rust-timer` sigue (el proceso nativo y el WebSocket del sistema siguen vivos).
- Al mostrarla, el hueco que se mide es de 415 807 ms (6,9 min) y el contador de BTC salta de 120 a 215 ticks en el minuto siguiente: la conexión no se había perdido (`opens=1 closes=0`), y los mensajes acumulados se procesan de golpe.
- En una ejecución anterior de 33 minutos con el mismo modo, la última línea de JS es de las 12:57:00 (ocultada a las 12:49:55; parada hacia las 12:58). A las 13:20:17 el JS volvió a ejecutarse **sin que se mostrara la ventana** (no hay `window:shown`): se ejecutaron de golpe los temporizadores atrasados, entre ellos el clic automático de Google. La causa no se conoce; coincide con órdenes manuales que se dieron en ese momento a la app (un `open` sobre la app en marcha y su cierre). Son dos de dos congelaciones, pero solo en una el despertar fue al mostrar la ventana.
- La vuelta al frente al mostrar con `SPIKE_SHOW_AFTER_S`: `lsappinfo front` dice «doji spike» tras `window:shown`. Tras la vuelta de Google (ejecución del plugin) solo consta `window:shown`; no se comprobó qué app quedó delante, que es el caso que importa para la incidencia #56. En #56 sí se comprobó en macOS: tras la vuelta, `lsappinfo front` dice «doji», con la ventana oculta y con ella visible.

**Qué falta por saber:** el modo del plugin se probó una vez (15 min, sin congelación). No se sabe si el sistema lo permitirá siempre, y WebView2 (Windows) y WebKitGTK (Linux) se comportan distinto.

## 4. Vuelta en local para Google (falso)

`start_fake_sign_in` (Rust, solo `std`) abre `127.0.0.1:0`, devuelve el puerto y atiende `GET /fake-google` (una página «Google (falso)» con un enlace «Permitir») y `GET /oauth/google?code=…&state=…`, que emite el evento `fake-oauth`, pide mostrar la ventana y darle el foco (`show` + `set_focus`) y cierra el puerto. No se carga nada de Google. La app abre la página con `@tauri-apps/plugin-opener`. Extracto de la ejecución del plugin (12:42):

```
12:42:24.251 oauth:listener port=57074
12:42:24.259 oauth: abriendo navegador port=57074 state=ErbfI5VD…
12:42:24.365 oauth:request GET /fake-google (puerto 57074)
12:42:24.397 oauth:request GET /favicon.ico (puerto 57074)
12:42:45.722 oauth:request GET /oauth/google (puerto 57074)
12:42:45.729 window:shown
12:42:45.732 oauth: callback ok state=match port=57074 code=fake-code ms=21480
12:42:45.735 oauth:listener closed port=57074 (callback received)
```

- El navegador del sistema se abrió (el puerto recibió su `GET /fake-google` y el `favicon.ico`) **con la ventana de la app oculta**, y no apareció ninguna petición de permisos que bloqueara la prueba.
- Con el `state` cambiado a mano (en la ejecución del webview de las 12:23): `oauth: state mismatch port=54741 (rechazado)`.
- Una ruta desconocida da 404, y con el puerto ya cerrado, `curl` recibe «conexión rechazada».
- A corregir en la app real: el puerto se cierra con **la primera** vuelta, aunque el `state` no coincida. En la app real conviene seguir escuchando hasta que llegue el `state` correcto o pase el límite de tiempo, para que una petición ajena no cancele el inicio de sesión.
- No se probó con Google real ni se pidió ninguna cuenta.

## 5. Reutilización de `shared/` y `server/`

| Pieza | Resultado |
|---|---|
| `shared/rsi.ts` | Se importa y funciona **sin cambios** (`RSI 14 de AAPL = 60.20`) |
| `server/provider/yahoo.ts`, `server/net.ts` | Sin cambios; ya están detrás de un puerto (`FetchLike`, `sleep`, `now`) |
| `server/provider/yahooStream.ts` | Sin cambios; está detrás de `SocketLike` y de los temporizadores |
| `server/provider/pricing.ts` | Se importa, pero `decodeTick` falla en el webview por `Buffer.from` (`ReferenceError`); con `globalThis.Buffer ??= { from: … atob … }` decodifica bien el tick real de BTC. Dentro de `createYahooStream` el error se traga en `readTick`, así que **sin el apaño no llegan ticks y no se ve ningún error** |
| `server/provider/yahooSummary.ts` | No sirve tal cual (ver arriba) |

**Qué impide correr el resto de `server/` dentro de la app:**

- 11 módulos importan `node:` (`fs`, `path`, `os`, `crypto`, `http`, `net`): `alertStream`, `atomicWrite`, `googleAuth`, `googleDrive`, `googleSync`, `historyCache`, `index`, `logoStore`, `serverEnv`, `stateStore` y `streamRoute`.
- Usan `Buffer`, que tampoco existe en el webview: `pricing`, `logoSources`, `googleAuth`, `index` y `logoStore`. Los dos primeros no importan `node:`.
- `index.ts` además levanta un servidor HTTP (`node:http`) y el stream de la interfaz por SSE.

**Y de `src/`:** habla con el servidor por `fetch('/api/…')` (`src/api/client.ts`) y recibe los precios y las alertas por `EventSource` (`src/api/tickStream.ts`, `src/hooks/useAlerts.ts`). Dentro de Tauri no hay servidor al que llamar, así que hace falta el «cliente de doji» de la fase 3.

## Captura

No se pudo hacer: `screencapture` falla con `could not create image from display` porque la terminal no tiene el permiso de «Grabación de pantalla» de macOS. Según lo acordado, no se tocó ningún ajuste del sistema y se decidió no incluir captura. La evidencia de que la ventana se dibuja son los registros (`js:history-drawn`, `window:geometry outer_position=160,160 outer_size=2200x1440 scale_factor=2`, es decir, 80,80 y 1100×720 puntos). Quien quiera la imagen puede hacerla a mano con la app lanzada.

## Números

| | Resultado | Comparación |
|---|---|---|
| Tamaño de la `.app` | **5,8 MiB** (`du -sh`) | La decisión de «Tauri 2 para las apps» decía «~10–20 MB» |
| Binario `doji-spike` | 5,8 MiB (6 056 896 bytes) | |
| Comprimida (`.dmg` UDZO, solo para medir) | **3,1 MiB** (3 295 458 bytes) | Electron: ~120 MB |
| Arranque en frío (primera vez que se abre la `.app` recién compilada) | `rust:start` a 404 ms, `dom-ready` a 1 307 ms, histórico pintado a 1 868 ms | |
| Arranque en caliente (3 ejecuciones) | `dom-ready` 373 / 316 / 327 ms; histórico pintado 860 / 837 / 744 ms | Mediana: 327 y 837 ms |
| Memoria, plugin, 1 min con el histórico pintado y el stream en marcha | **194 MB** de huella: proceso principal 31 + WebKit GPU 65 + Networking 5 + WebContent 93 | |
| Memoria, webview, 1 min | **148 MB**: 27 + GPU 25 + Networking 6 + WebContent 90 | La del GPU varió de 25 a 65 MB entre ejecuciones |
| Memoria, webview, tras 15 min oculta (JS congelado) | **156 MB**: 27 + GPU 16 + Networking 8 + WebContent 105 | |

La huella es la de `footprint <pid>` (proceso principal más los de `com.apple.WebKit.*` nuevos). La memoria del modo plugin tras 15 minutos ocultos no se midió bien (el script solo recogió el proceso del GPU); el proceso principal siguió en 26–29 MB.

## Qué significa para las fases 3 y 4

- **Puerto «pedir datos» (incidencia #50):** basta `@tauri-apps/plugin-http` para el HTTP; no hizo falta tocar cabeceras ni `Origin`. `createYahooProvider` y `withTimeout` funcionan tal cual. Para la sesión de Yahoo (cookie + crumb) el puerto tiene que dejar el tarro de cookies al cliente nativo, no a `getSetCookie()` y `Cookie` de `yahooSummary.ts`. El permiso de la ventana solo deja `https://*.yahoo.com/*`; habrá que añadir Twelve Data, Google y lo que se use.
- **Puerto de WebSocket:** `createYahooStream` ya está detrás de `SocketLike`. Los dos adaptadores funcionan; el del plugin es el que se mantuvo vivo con la ventana oculta. `readTick` debería registrar los errores en lugar de tragárselos (así se habría visto el fallo de `Buffer`). `decodeTick` tiene que cambiar `Buffer.from` por una decodificación base64 sin Node.
- **Qué ata a Node (incidencias #50 y #51):** los módulos `node:` y `Buffer` de arriba, para los puertos de archivos, claves y reloj, y en `src/`, `/api/…` y `EventSource` para el cliente de doji. Esto confirma el plan de la fase 3.
- **Alertas con la ventana cerrada (incidencia #55):** no se puede confiar en JS dentro del webview. Mover la vigilancia a Rust, que mantiene el WebSocket y su temporizador (`rust-timer` sin un solo retraso en 19 min) y avisa por la notificación del sistema y por Telegram; el webview solo se entera al mostrarse. La alternativa de dejar el WebSocket del plugin y el JS «despierto» no está garantizada.
- **Entrar con Google (incidencia #56):** el navegador del sistema y la vuelta a `http://127.0.0.1:<puerto>/oauth/google` funcionan con un puerto libre elegido por el sistema. Hoy el `redirectUri` es fijo (`:4780`); en la app será el puerto que dé el sistema, y Google lo admite para los clientes de escritorio con la dirección de bucle local (guía [«OAuth 2.0 for Mobile & Desktop Apps»](https://developers.google.com/identity/protocols/oauth2/native-app#redirect-uri_loopback), «Loopback IP address flow»). **No se probó con Google real.** Hay que decidir qué hacer con un `state` incorrecto (seguir escuchando) y que el puerto escuche solo en `127.0.0.1`. Ya está resuelto en #56: la app escucha solo en `127.0.0.1`, en un puerto que da el sistema, y una vuelta con un `state` incorrecto recibe la tarjeta de enlace caducado y sigue escuchando.
- **CSP (incidencia #54):** el experimento usa `csp: null`. La app real necesita una CSP de verdad (`connect-src` para Yahoo, `ws`/`wss` y lo que haga falta), junto con el alcance del plugin de HTTP y los permisos por ventana.
- **Tamaño:** 5,8 MiB (3,1 MiB comprimida) deja margen de sobra frente a los «~10–20 MB» previstos. La app real, con la interfaz y el core, será mayor.

## Solo probado en el Mac

- **Windows (WebView2):** el freno de temporizadores y la suspensión de páginas ocultas; si el cortafuegos avisa al abrir el puerto local; el tamaño y la memoria.
- **Linux (WebKitGTK):** el icono de la barra necesita `libayatana-appindicator`, y en GNOME una extensión; el mismo freno de ventanas ocultas.
- **Entre semana, con la bolsa abierta:** el ritmo de ticks de AAPL y EURUSD=X.
- **No se vio nada en pantalla:** el icono de la barra de menús, el menú «Mostrar» / «Salir» (la función `show_main` sí se ejercitó por la vuelta de Google y por `SPIKE_SHOW_AFTER_S`, pero no el clic del menú) y la ventana en sí. Quien lo pruebe a mano debe mirarlos.
- **Una sola ejecución** del modo plugin de 15 minutos; el modo webview, dos.

## Cómo repetirlo

Con Node 26 (`npx -y -p node@26 -c '…'`, porque el global es el 22) y Rust (`. ~/.cargo/env`):

```bash
cd experimentos/tauri
npx -y -p node@26 -c 'npm ci'
npx -y -p node@26 -c './node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vite build'
. ~/.cargo/env && npx -y -p node@26 -c './node_modules/.bin/tauri build --bundles app'

APP="src-tauri/target/release/bundle/macos/doji spike.app/Contents/MacOS/doji-spike"
"$APP"                                                               # a mano
SPIKE_WS_MODE=webview SPIKE_CLOSE_AFTER_S=120 SPIKE_SHOW_AFTER_S=1020 "$APP"   # 15 min oculta
SPIKE_AUTO_OAUTH=5 "$APP"                                            # abre el navegador solo
tail -f ~/Library/Logs/io.github.dojicharts.dojispike/spike.log
```

Para medir el tamaño comprimido: `hdiutil create -volname "doji spike" -srcfolder "<app>" -format UDZO spike.dmg` (nunca `--bundles dmg`, que usa AppleScript sobre Finder). Al terminar, borrar `src-tauri/target` (varios cientos de MB) y las carpetas `io.github.dojicharts.dojispike` de `~/Library/Logs`, `~/Library/WebKit` y `~/Library/Caches`.
