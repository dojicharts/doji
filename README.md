<img src="packages/ui/public/favicon.svg" width="56" height="56" alt="doji" />

# doji

Gráficos de bolsa que corren en tu ordenador. Sin cuentas de doji, sin suscripciones y sin mandar tus listas a ningún servidor nuestro. Si quieres, guarda tu configuración en tu propio Google Drive.

Tiene listas de seguimiento, indicadores, dibujos y alertas que te llegan a Telegram aunque no tengas el navegador abierto. Además, tu aplicación de IA puede leer tus gráficos y trabajar sobre ellos.

La interfaz está en inglés y en español: por defecto usa el idioma de tu sistema, y lo cambias en "Settings" › "General" › "Language".

## Empezar

En Mac, sin Node: descarga el `.dmg` de la última versión en [Releases](https://github.com/dojicharts/doji/releases), arrastra doji a Aplicaciones y, la primera vez, ábrelo desde Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente». En Windows, sin Node: descarga el `-setup.exe` de la última versión en Releases y ábrelo; se instala sin permisos de administrador y, la primera vez, SmartScreen avisa: «Más información» › «Ejecutar de todas formas». En Linux (Intel o AMD de 64 bits, Ubuntu 22.04 o Debian 12 en adelante, o una Fedora reciente), sin Node: el `.deb` (Ubuntu, Debian) o el `.rpm` (Fedora) de la última versión en Releases, o el `.AppImage`, que se abre sin instalar tras darle permiso de ejecución. La app de escritorio se actualiza sola a partir de la versión que trae esa función; las anteriores se actualizan una vez a mano, descargando el instalador. Además [aún no hace todo](apps/native/README.md#lo-que-aún-no-hace).

Con Node, en cualquier sistema (necesitas Node 26 o posterior):

```bash
npm install
npm start
```

Abre <http://127.0.0.1:4780>. Para usar otro puerto: `PORT=4790 npm start`.

## Qué hace

- **Gráficos.** Acciones, ETF, divisas, criptomonedas, índices y futuros, en velas diarias, semanales o mensuales. Precios en vivo, vista en euros, dos gráficos lado a lado, diez temas y modo repetición para practicar sobre el pasado.
- **Indicadores.** Volumen, RSI, MACD, Bollinger y medias móviles. También soportes y resistencias automáticos, perfil de volumen, patrones de velas, huecos sin cerrar y divergencias del RSI. Marca resultados y dividendos sobre el gráfico.
- **Dibujos.** Líneas de tendencia, horizontales y verticales, canales, rectángulos, zonas, texto, posiciones largas y cortas, y una regla. `Cmd+Z` deshace.
- **Alertas.** Sobre líneas, posiciones e indicadores. Las vigila el servidor, así que llegan por Telegram aunque no haya ninguna pestaña abierta. Con la app abierta, avisan también en pantalla y con una notificación del Mac.
- **Listas.** Varias listas con secciones, banderas, columnas extra (RSI, distancia al máximo, próximos resultados…), filtros guardados y tus posiciones con su ganancia. Se importan y exportan en CSV o en el formato de TradingView.
- **Contexto.** Ficha de la empresa, noticias, calendario de resultados y una nota por acción.

Pulsa `?` para ver todos los atajos. Con el gráfico delante, escribir una letra abre el buscador.

El detalle de cada función está en la [guía](docs/guia.md). Qué cambia en cada versión, en [CHANGELOG.md](CHANGELOG.md).

## Conectar tu IA

doji incluye un servidor [MCP](https://modelcontextprotocol.io). Con él, tu aplicación de IA (Claude, ChatGPT, Copilot…) puede leer tus listas y gráficos, dibujar líneas, poner alertas y escribir notas, todo con tu propia suscripción. doji no llama a ninguna IA ni necesita claves.

En la app de escritorio, "Settings" › "Accounts" › "Connect your AI" te da lo que tienes que pegar, sin Node.

Con el doji del repositorio en marcha, registra este comando en tu aplicación. Cambia `<doji>` por la ruta de la carpeta:

```bash
claude mcp add --scope user doji -- <doji>/node_modules/.bin/tsx <doji>/apps/mcp/index.ts
```

La IA no puede borrar listas ni los dibujos que hiciste tú, y no ve cuántas acciones tienes ni a qué precio las compraste salvo que actives "Share positions with the AI" en "Settings" › "Accounts". La configuración para otras aplicaciones y la lista de herramientas están en la [guía](docs/guia.md#conectar-tu-ia-mcp).

## Tus datos

Todo se guarda en la carpeta `data/`, que no se versiona:

| Archivo | Qué guarda |
|---|---|
| `data/state.json` | Tu configuración: listas, dibujos, alertas, notas y posiciones. Es lo que hay que copiar para tener una copia de seguridad. |
| `data/state.json.bak-*` | Copias automáticas: una por día, de los últimos siete días, y aparte las diez últimas con la hora: las que doji descarta al sincronizar con Google Drive y las de un `state.json` que no podía leer. |
| `data/telegram.json`, `data/backup.json` | Las claves de Telegram y las de las fuentes de reserva. Ni se exportan ni se suben a Google Drive. |
| `data/google.json` | Tu sesión de Google, si guardas la configuración en Drive. Solo se envía a Google y nunca se sube. |
| `data/google-synced.json` | Las dos últimas copias de Drive, para mezclar los cambios de varios ordenadores. Nunca se sube. |
| `data/cache/` | Históricos y logos descargados. Se puede borrar sin perder nada. |

"Export settings", en "Settings" › "Configuration", hace la misma copia desde la app. Para usar otra carpeta: `DOJI_DATA_DIR=/otra/carpeta npm start`.

Si entras con Google ("Sign in", al final de la barra de arriba, o en "Settings" › "Accounts"), doji guarda una copia de `state.json` en la carpeta `doji` de tu Google Drive y la mantiene al día entre ordenadores. Las claves de Telegram, las de las fuentes de reserva y `cache/` nunca se suben. Esa misma barra enseña con qué cuenta has entrado y si Drive está al día, y se puede ocultar. Es opcional y necesita un cliente de Google: cómo funciona y cómo se crea, en la [guía](docs/guia.md#guardar-en-google-drive).

## De dónde salen los precios

De los endpoints públicos de Yahoo Finance. No es una API oficial: puede cambiar o fallar sin aviso. Las bolsas europeas llegan con 15 minutos de retraso.

Si Yahoo deja de responder, doji enseña el último histórico guardado y lo avisa en la barra de arriba. Si además pones claves gratuitas en "Settings" › "Data", pide ahí lo que puede hasta que Yahoo vuelva: los históricos diarios a Twelve Data o a Alpha Vantage, y el último precio de las acciones de EE. UU. a Finnhub (no para las alertas). Qué cubre cada una y sus límites, en la [guía](docs/guia.md#configuración).

## Desarrollo

```bash
npm run dev     # servidor y Vite con recarga en caliente (http://127.0.0.1:5173)
npm test        # tests
npm run smoke   # prueba completa en Chrome (ver la guía antes de usarla)
npm run native  # la app de escritorio, con recarga en caliente (necesita Rust)
```

Si otro doji ya usa el puerto 4780, `npm run dev` no arranca, para no enseñar ni cambiar sus datos: cómo usar otro puerto y otra carpeta, en [CONTRIBUTING.md](CONTRIBUTING.md#preparar-el-entorno).

El repositorio usa [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces): cada parte de doji tiene su `package.json`, y los comandos se ejecutan siempre desde la raíz.

| Carpeta | Qué hay |
|---|---|
| `packages/ui/` | La app (React). Habla con doji por un cliente (`packages/ui/api/`): por HTTP con el servidor, o con `packages/core/` en el mismo proceso. |
| `packages/core/` | La lógica de doji, sin nada de Node: API, caché, alertas, copia en Google Drive y fuentes de datos (`packages/core/provider/`). Lo que depende de la plataforma le llega por sus puertos (`packages/core/ports.ts`). También dice dónde guardan sus datos las apps de cada sistema (`packages/core/appDataFolder.ts`); el doji del repositorio usa `data/`. |
| `packages/shared/` | Lógica que usan los dos lados: indicadores, alertas, fechas, tipos. |
| `apps/server/` | El servidor local en Node: arranca esa lógica, sirve la app y da a cada puerto su versión para Node (`apps/server/node/`). |
| `packages/mcp/` | Las herramientas de doji para tu IA (MCP), sin Node: las sirven `apps/mcp/` en el doji del repositorio y la ventana de `apps/native/` en la app. |
| `apps/mcp/` | El servidor MCP del doji del repositorio: lleva por stdio las herramientas de `packages/mcp/` al servidor por HTTP. `mcp/index.ts`, en la raíz, solo lo arranca, para quien ya registró esa ruta en su aplicación de IA. |
| `apps/native/` | La app de escritorio (Tauri 2): la interfaz y `packages/core/` en una ventana, sin Node ni servidor. Cómo compilarla, en [`apps/native/README.md`](apps/native/README.md). |
| `scripts/` | La prueba completa en Chrome, la prueba de la app de escritorio (`npm run smoke:native`), las capturas, la comprobación previa de `npm run dev`, la orden que abre el pull request de una versión (`npm run release`) y las que miden el rendimiento (`npm run perf` y `npm run perf:native`, ver [docs/rendimiento.md](docs/rendimiento.md)). |
| `experimentos/` | Pruebas aisladas que no forman parte de doji, cada una con su `package.json`. Hoy, la de Tauri ([resultados](docs/desktop/prueba-tauri.md)). |

Cada cambio entra por un pull request, nunca directo a `main`:

- El título sigue [Conventional Commits](https://www.conventionalcommits.org/), en inglés: `feat: add market ticker`.
- Se fusiona siempre con squash.
- Antes tienen que pasar `tests`, `build` y `conventional-title`. CodeRabbit revisa cada pull request.

Cómo colaborar, paso a paso: [CONTRIBUTING.md](CONTRIBUTING.md).

## Avisos

- Proyecto personal, sin relación con TradingView ni con Yahoo. Nada de lo que muestra es una recomendación de inversión.
- El gráfico usa [Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0); el logo de la esquina es la atribución que pide su licencia. TradingView Lightweight Charts™, Copyright (c) 2026 TradingView, Inc. <https://www.tradingview.com/>
- Este repositorio no contiene precios, históricos ni logos. La app los pide desde tu ordenador para tu propio uso; pertenecen a sus dueños y su uso depende de las condiciones de cada servicio.

## Licencia

[MIT](LICENSE). Las dependencias conservan cada una la suya.
