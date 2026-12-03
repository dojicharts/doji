# apps/native

La app de escritorio de doji, hecha con [Tauri 2](https://v2.tauri.app/). Abre doji en su propia ventana, con la interfaz (`packages/ui/`) y la lógica (`packages/core/`) dentro de la página web de la ventana, sin Node, sin servidor y sin abrir ningún puerto: doble clic y listo. Habla con la interfaz por el cliente que corre en el mismo proceso (`packages/ui/api/inProcessClient.ts`).

La parte de Rust (`src-tauri/`) solo hace lo que una página no puede: leer y escribir en la carpeta de datos, guardar las claves, abrir los enlaces en el navegador y esperar a que se guarde lo pendiente antes de salir. El resto es la ventana (`main.tsx`, `openDoji.ts` y `tauri/`, que da a cada puerto de core su versión para Tauri, como `apps/server/node/` lo hace para Node).

## Requisitos

- Node 26 o posterior (`.nvmrc`).
- Rust, con [rustup](https://rustup.rs/), y [los requisitos de Tauri](https://v2.tauri.app/start/prerequisites/) de tu sistema: las Command Line Tools en macOS, WebView2 y las herramientas de C++ de Visual Studio (MSVC) en Windows, y `webkit2gtk-4.1` y compañía en Linux.

## Comandos

Desde la raíz del repositorio:

```bash
npm run native         # la app con recarga en caliente (usa el puerto 1430 para la ventana)
npm run native:build   # compila la app: en macOS, apps/native/src-tauri/target/release/bundle/macos/doji.app
npm run smoke:native   # arranca la app compilada con una carpeta de datos de prueba y comprueba que se abre, lee los ajustes y cierra guardando
```

En Windows y Linux, `npm run native:build` compila solo el ejecutable (`apps/native/src-tauri/target/release/doji`), sin instalador; está sin probar allí.

Para compilar en macOS el instalador `.dmg` que sube GitHub Actions (un solo archivo para Apple Silicon e Intel):

```bash
rustup target add x86_64-apple-darwin   # una vez
CI=true npm run build:app -w apps/native -- --target universal-apple-darwin --bundles app,dmg
```

Deja `apps/native/src-tauri/target/universal-apple-darwin/release/bundle/dmg/doji_<versión>_universal.dmg`. `CI=true` evita que el empaquetador maneje Finder con AppleScript, que pide permiso de Automatización. Para probar esa app: `DOJI_NATIVE_APP=apps/native/src-tauri/target/universal-apple-darwin/release/bundle/macos/doji.app/Contents/MacOS/doji npm run smoke:native`.

Las comprobaciones de Rust, que GitHub Actions no hace, se pasan después de `npm run build` (la ventana compilada tiene que existir):

```bash
cargo fmt --manifest-path apps/native/src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path apps/native/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/native/src-tauri/Cargo.toml
```

## Publicar una versión

Subir la etiqueta `vX.Y.Z` de la versión del `package.json` lanza `.github/workflows/release.yml`: compila en GitHub Actions el `.dmg` universal y crea la release con las notas de esa versión en `CHANGELOG.md`. Si la etiqueta no coincide con el `package.json`, falla antes de compilar y no publica nada. Con un sufijo (`v0.2.0-prueba`) sale como prerelease, que no pasa a ser la última versión.

Un sistema nuevo es una entrada más en la matriz del job `installer`: el runner, los targets de Rust, los argumentos de `tauri build` y los archivos que sube. El último job reúne los archivos de todos y crea la release.

Sin firma de pago: la app va firmada ad-hoc (`signingIdentity: "-"` en `tauri.macos.conf.json`), que es gratis y no necesita cuenta de Apple. Sin eso, macOS diría en Apple Silicon que la app está dañada. La primera vez avisa de que no puede verificarla y se abre desde Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente».

## Dónde guarda los datos

En la carpeta que da `packages/core/appDataFolder.ts`, la misma que usará cada app de escritorio:

| Sistema | Carpeta |
|---|---|
| macOS | `~/Library/Application Support/doji` |
| Windows | `%APPDATA%\doji` |
| Linux | `$XDG_DATA_HOME/doji`, o `~/.local/share/doji` |

Es distinta de la carpeta `data/` del doji del repositorio. Las claves (Telegram, fuentes de reserva) van en archivos de esa carpeta, como en el servidor; el sistema de claves del sistema operativo queda para más adelante.

Variables de entorno, para quien desarrolla y prueba:

- `DOJI_DATA_DIR=/ruta/completa`: usa esa carpeta en vez de la de arriba. Tiene que ser una ruta completa.
- `DOJI_OFFLINE=1`: no pide nada fuera (Yahoo, Telegram ni las fuentes de reserva).
- `DOJI_TEST_HOOKS=1`: abre la ventana oculta y cierra al recibir `close` por la entrada estándar, por el mismo camino que el botón rojo. Lo usa `npm run smoke:native`.

El sistema crea además carpetas propias de la ventana: `~/Library/WebKit/io.github.dojicharts.doji` y `~/Library/Caches/io.github.dojicharts.doji` en macOS. Esta última guarda el bote de cookies del cliente HTTP (la sesión de Yahoo), que es el mismo para cualquier `DOJI_DATA_DIR`.

Para una prueba a mano sin tocar tus datos, en macOS: `open --env DOJI_DATA_DIR=/tmp/doji-prueba apps/native/src-tauri/target/release/bundle/macos/doji.app`.

## Traer los datos del doji del repositorio

En la app, "Settings", "Import settings…", elige el `data/state.json` de la carpeta de tu doji del repositorio, mira lo que trae y lo que hay ahora, y pulsa "Replace". Las claves de Telegram y de las fuentes de reserva no están en ese archivo (`data/telegram.json` y `data/backup.json`): hay que ponerlas otra vez en "Settings". Más detalle en la [guía](../../docs/guia.md#configuración).

Con Google Drive, cuando la app pueda iniciar sesión ([#56](https://github.com/dojicharts/doji/issues/56)), entrar con la misma cuenta trae la copia de Drive sin preguntar si la app aún no tiene configuración, y pregunta cuál conservar si ya tiene.

## Cómo cierra

Al cerrar la ventana (botón rojo, Cmd+W o Alt+F4) o salir con Cmd+Q, la app no sale de inmediato: avisa a la página, esta guarda lo pendiente (los ajustes y la vista del gráfico) y, cuando la escritura ha terminado, le dice a Rust que salga. Si la página no contesta, sale a los 5 segundos. En macOS, Cmd+Q es un elemento del menú propio, porque el de serie sale sin preguntar.

## Seguridad

La página tiene una política de contenido estricta (`tauri.conf.json`): solo carga lo suyo, y todo lo que sale a internet lo hace por los plugins de Tauri (`plugin-http` y `plugin-websocket`), que solo conocen los servidores de los que doji pide datos (`src-tauri/capabilities/default.json`). La ventana nunca sale de doji: un enlace de una noticia, de la web de una empresa o el logo de TradingView se abre en el navegador del sistema.

## Lo que aún no hace

- Instaladores de Windows ([#121](https://github.com/dojicharts/doji/issues/121)) y Linux ([#122](https://github.com/dojicharts/doji/issues/122)) y actualizaciones automáticas ([#59](https://github.com/dojicharts/doji/issues/59)). La firma de pago de Apple y Microsoft no se compra ([PENDIENTES.md › No pagar nunca](../../PENDIENTES.md#no-pagar-nunca)).
- Bandeja, seguir en segundo plano al cerrar la ventana y alertas con la ventana cerrada ([#55](https://github.com/dojicharts/doji/issues/55)).
- Iniciar sesión con Google, que por ahora no aparece ([#56](https://github.com/dojicharts/doji/issues/56)).
- Servir a las aplicaciones de IA por MCP ([#57](https://github.com/dojicharts/doji/issues/57)).
- Pruebas en Windows y Linux reales ([#61](https://github.com/dojicharts/doji/issues/61)).

Limitaciones conocidas, sin incidencia propia:

- «Export settings», la exportación a CSV y las capturas del gráfico no descargan todavía: la página libera el archivo enseguida y WebKit necesita un manejador de descargas que aún no está.
- No hay notificaciones del sistema.
- No hay una sola instancia: abrir la app dos veces abre dos ventanas que escriben en la misma carpeta (en macOS, abrir la `.app` de nuevo reutiliza la que ya corre).
- Una salida ordenada por el sistema (Salir desde el Dock, cerrar la sesión, Monitor de Actividad) no espera a que se guarde: solo Cmd+Q, el botón rojo y Cmd+W esperan.
- Las claves no están en el llavero del sistema.
