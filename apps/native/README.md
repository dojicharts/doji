# apps/native

La app de escritorio de doji, hecha con [Tauri 2](https://v2.tauri.app/). Abre doji en su propia ventana, con la interfaz (`packages/ui/`) y la lógica (`packages/core/`) dentro de la página web de la ventana, sin Node y sin servidor: doble clic y listo. Solo abre puertos en `127.0.0.1`: uno mientras entras con Google y otro, mientras está abierta, para las aplicaciones de IA (más abajo). Habla con la interfaz por el cliente que corre en el mismo proceso (`packages/ui/api/inProcessClient.ts`).

La parte de Rust (`src-tauri/`) hace lo que una página no puede: leer y escribir en la carpeta de datos, guardar las claves, abrir los enlaces en el navegador, esperar a que se guarde lo pendiente antes de salir, mantener el icono de la barra de menús o la bandeja y vigilar las alertas aunque la ventana esté cerrada. El resto es la ventana (`main.tsx`, `openDoji.ts` y `tauri/`, que da a cada puerto de core su versión para Tauri, como `apps/server/node/` lo hace para Node).

## Requisitos

- Node 26 o posterior (`.nvmrc`).
- Rust, con [rustup](https://rustup.rs/), y [los requisitos de Tauri](https://v2.tauri.app/start/prerequisites/) de tu sistema: las Command Line Tools en macOS, WebView2 y las herramientas de C++ de Visual Studio (MSVC) en Windows, y en Linux, en Ubuntu y Debian, `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev`.

## Comandos

Desde la raíz del repositorio:

```bash
npm run native         # la app con recarga en caliente (usa el puerto 1430 para la ventana)
npm run native:build   # compila la app: en macOS, apps/native/src-tauri/target/release/bundle/macos/doji.app
npm run smoke:native   # arranca la app compilada con una carpeta de datos de prueba y comprueba que se abre, lee los ajustes, rechaza una actualización falsa que no firmó doji, entra con un Google falso, exporta los ajustes, una lista y la imagen del gráfico, vigila una alerta con la ventana oculta, cierra guardando y, con una versión nueva fingida, reinicia desde la franja de arriba
npm run smoke:native -- --hidden-minutes=16   # lo mismo, con red y 16 minutos con la ventana oculta: cada minuto Rust tiene que oír precios de Yahoo, y al final una alerta tiene que llegar a un Telegram de prueba
```

En Windows, `npm run native:build` compila además el instalador, `apps/native/src-tauri/target/release/bundle/nsis/doji_<versión>_x64-setup.exe`, el mismo que sube GitHub Actions (Tauri descarga NSIS solo). En Linux compila además los tres paquetes que sube GitHub Actions, `apps/native/src-tauri/target/release/bundle/appimage/doji_<versión>_amd64.AppImage`, `bundle/deb/doji_<versión>_amd64.deb` y `bundle/rpm/doji-<versión>-1.x86_64.rpm` (Tauri descarga linuxdeploy solo para el AppImage). Para probar el AppImage: `DOJI_NATIVE_APP=apps/native/src-tauri/target/release/bundle/appimage/doji_<versión>_amd64.AppImage npm run smoke:native`; sin pantalla, antepón `dbus-run-session -- xvfb-run -a`. Si `native:build` falla con `failed to run linuxdeploy`, repítelo con `-v` para ver la causa.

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

Cuando entra en `main` un commit que sube la versión del `package.json` (el pull request de `npm run release`, en [Versiones](../../CONTRIBUTING.md#versiones)), `.github/workflows/release.yml` crea la etiqueta `vX.Y.Z` en ese commit y, en la misma ejecución, compila en GitHub Actions el `.dmg` universal, el instalador de Windows y los paquetes de Linux (`.AppImage`, `.deb` y `.rpm`), y crea la release con las notas de esa versión en `CHANGELOG.md`. Antes de publicar, el job de Windows instala ese instalador en silencio en el runner, comprueba que WebView2, el acceso directo del menú Inicio y la entrada de desinstalación están, y pasa `npm run smoke:native` contra la app instalada. El de Linux compila en Ubuntu 22.04, para que el AppImage se abra en Ubuntu 22.04, Debian 12 y sistemas posteriores, y antes de publicar pasa `npm run smoke:native` contra el AppImage, instala el `.deb` y lo pasa contra `/usr/bin/doji`, e instala el `.rpm` en un contenedor de Fedora. Subir a mano una etiqueta `vX.Y.Z` hace lo mismo, sin crearla. Si la etiqueta no coincide con el `package.json`, falla antes de compilar y no publica nada. Con un sufijo (`v0.2.0-prueba`) sale como prerelease, que no pasa a ser la última versión.

Un sistema nuevo es una entrada más en la matriz del job `installer`: el runner, los targets de Rust, los argumentos de `tauri build` y los archivos que sube. El último job reúne los archivos de todos y crea la release.

Las actualizaciones van firmadas con una clave propia y gratuita (más abajo, en [Actualizaciones](#actualizaciones)). El job `installer` firma con los secretos `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` de GitHub Actions, a través de `src-tauri/tauri.release.conf.json` (`--config`, solo en `release.yml`): un `npm run native:build` en tu ordenador no necesita la clave. Cada sistema sube su archivo de actualización con su firma (`.app.tar.gz`, `-setup.exe`, `.AppImage`, `.deb`, `.rpm`) y el job `publish` escribe `latest.json` con `scripts/updateManifest.ts`, que falla si falta una firma, antes de crear la release. Las firmas no se suben: su contenido va dentro de `latest.json`. `latest.json` y el `.app.tar.gz` son para la app; no hace falta descargarlos.

La clave privada no está en el repositorio: la guarda en un lugar seguro quien publica, además de en los secretos. Sin ella, o sin su contraseña, no se pueden firmar más actualizaciones: las apps instaladas solo pasarían a otra clave reinstalando a mano. Para probar una actualización de verdad sin publicar, compila con la clave en el entorno, por ejemplo `TAURI_SIGNING_PRIVATE_KEY=<ruta de la clave> TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$(cat <archivo de la contraseña>)" npm run build:app -w apps/native -- --bundles appimage --config src-tauri/tauri.release.conf.json`, y sirve el `latest.json` desde `127.0.0.1` con `DOJI_UPDATES_URL` (más abajo).

Sin firma de pago: la app va firmada ad-hoc (`signingIdentity: "-"` en `tauri.macos.conf.json`), que es gratis y no necesita cuenta de Apple. Sin eso, macOS diría en Apple Silicon que la app está dañada. La primera vez avisa de que no puede verificarla y se abre desde Ajustes del Sistema › Privacidad y seguridad › «Abrir igualmente».

El instalador de Windows (NSIS, solo x64) tampoco va firmado: SmartScreen avisa la primera vez y se abre con «Más información» › «Ejecutar de todas formas». Se instala para el usuario en `%LOCALAPPDATA%\doji`, sin administrador, y si falta WebView2 lo instala (`webviewInstallMode` en `tauri.windows.conf.json`).

Los paquetes de Linux (solo x86_64, ver la entrada `linux` de la matriz en `.github/workflows/release.yml`) tampoco van firmados. El `.AppImage` se abre sin instalar, pero necesita permiso de ejecución (`chmod +x`). El `.deb` y el `.rpm` traen WebKitGTK y la biblioteca de la bandeja como dependencias; el `.rpm` solo se prueba en Fedora.

## Dónde guarda los datos

En la carpeta que da `packages/core/appDataFolder.ts`, la misma que usará cada app de escritorio:

| Sistema | Carpeta |
|---|---|
| macOS | `~/Library/Application Support/doji` |
| Windows | `%APPDATA%\doji` |
| Linux | `$XDG_DATA_HOME/doji`, o `~/.local/share/doji` |

Además de `state.json`, la carpeta tiene `mcp.json`, con la puerta de las aplicaciones de IA (más abajo).

Es distinta de la carpeta `data/` del doji del repositorio. Las claves (Telegram, fuentes de reserva) van en archivos de esa carpeta, como en el servidor; el sistema de claves del sistema operativo queda para más adelante.

Variables de entorno, para quien desarrolla y prueba:

- `DOJI_DATA_DIR=/ruta/completa`: usa esa carpeta en vez de la de arriba. Tiene que ser una ruta completa.
- `DOJI_OFFLINE=1`: no pide nada fuera (Yahoo, Telegram ni las fuentes de reserva).
- `DOJI_TEST_HOOKS=1`: abre la ventana oculta y obedece órdenes por la entrada estándar, una por línea: `close` (como el botón rojo: oculta la ventana), `show` (como «Open doji»), `quit` (como «Quit doji»), `prices SIMBOLO=PRECIO …` (da esos precios a las alertas como si los hubiera dicho Yahoo), `login on|off` (como la casilla de abrir al iniciar el ordenador), `google` (como «Sign in with Google»), `update <versión>` (avisa de esa versión como si acabara de instalarse, sin descargar ni instalar nada) y `click <botón>` (pulsa ese botón o enlace de la página, por su nombre o su texto, por ejemplo `click Export settings`). Lo usa `npm run smoke:native`.
- `DOJI_SAVE_DIR=/ruta/completa`: solo con `DOJI_TEST_HOOKS=1`: guarda ahí los archivos que se exportan, sin abrir el diálogo de guardar.
- `DOJI_TELEGRAM_API=http://127.0.0.1:puerto`: manda los avisos de Telegram a esa dirección en vez de a `api.telegram.org`. Solo vale con `DOJI_TEST_HOOKS=1`.
- `DOJI_UPDATES_URL=http://127.0.0.1:puerto/latest.json`: busca actualizaciones en ese servidor, de inmediato, en vez de en GitHub, aunque esté `DOJI_OFFLINE`, y acepta `http`. Solo vale con `DOJI_TEST_HOOKS=1`; sin `DOJI_UPDATES_URL`, `DOJI_TEST_HOOKS=1` no busca actualizaciones. La firma se comprueba igual.
- `DOJI_GOOGLE_API=http://127.0.0.1:puerto`: habla con ese Google falso en vez de con el de verdad. Solo vale con `DOJI_TEST_HOOKS=1`, que además permite a la ventana llamar a esa dirección y hace que la app imprima `opened outside: <dirección>` en vez de abrir el navegador.

El sistema crea además carpetas propias de la ventana: `~/Library/WebKit/io.github.dojicharts.doji` y `~/Library/Caches/io.github.dojicharts.doji` en macOS. Esta última guarda el bote de cookies del cliente HTTP (la sesión de Yahoo), que es el mismo para cualquier `DOJI_DATA_DIR`.

Para una prueba a mano sin tocar tus datos, en macOS: `open --env DOJI_DATA_DIR=/tmp/doji-prueba apps/native/src-tauri/target/release/bundle/macos/doji.app`.

## Con la ventana cerrada

Cerrar la ventana (botón rojo, Cmd+W o Alt+F4) no sale de doji: la oculta y la app sigue en marcha con un icono en la barra de menús (macOS) o en la bandeja del sistema (Windows y Linux). En macOS, mientras la ventana está oculta no hay icono en el Dock, y abrir la `.app` otra vez enseña la ventana. El menú del icono tiene «Open doji» (enseña la ventana) y «Quit doji»; en Windows, un clic izquierdo en el icono enseña la ventana. Si el sistema no deja crear el icono, cerrar la ventana sale de doji, como antes, para no dejarlo en marcha sin poder volver a él.

Las alertas las vigila Rust, no la página, porque con la ventana oculta WebKit frena el JavaScript de la página y puede dejarla congelada pasados 7 u 8 minutos (`docs/desktop/prueba-tauri.md`):

- La página manda a Rust qué vigilar (`alerts_plan`, cada vez que guarda los ajustes) y las cotizaciones diarias de las acciones con alertas sobre indicadores (`alerts_closes`).
- Rust oye los precios de Yahoo por su canal en vivo (con latido cada 15 s y reconexión con espera creciente) y los pregunta cada 30 s, aplica las mismas reglas que `packages/shared` (los casos de `alertCases.json` los pasan los tests de TypeScript y los de Rust) y, cuando una salta, enseña una notificación del sistema y manda el aviso a Telegram si hay un chat enlazado.
- Lo que salta queda en `alerts-pending.json`, en la carpeta de datos, hasta que la página lo anota (historial, desarmar la línea o la alerta) por el almacén de ajustes de siempre y se lo dice a Rust (`alerts_recorded`). Mientras tanto Rust no vuelve a avisar de esa alerta. Rust nunca escribe `state.json`.
- Cada minuto, mientras vigila algo, imprime `alerts: N prices in the last minute, stream open|closed`.

Abrir doji una segunda vez con la app ya en marcha enseña su ventana en vez de arrancar otra que vigilaría las alertas por duplicado. Con `DOJI_DATA_DIR` no se aplica, para que las pruebas nunca se encuentren con un doji en marcha.

«Open doji when the computer starts», en «Settings» › «General», hace que el sistema abra doji al iniciar la sesión con `--hidden`: sin ventana y vigilando. En Linux escribe `doji.desktop` en la carpeta `autostart` de `$XDG_CONFIG_HOME` (`~/.config` si no está); en macOS un LaunchAgent; en Windows una clave `Run` del registro.

## Conectar tu IA (MCP)

Una aplicación de IA (Claude Code, Claude Desktop, Codex, Copilot CLI…) usa las mismas herramientas que el doji del repositorio (`packages/mcp/`), sin Node, con la app instalada:

```
App de IA ──stdio──► doji --mcp (el puente, Rust, sin ventana)
                       │ lee <datos>/mcp.json {port, token, pid}
                       │ POST http://127.0.0.1:<port>/mcp  (Bearer token, X-Doji-Session)
                       ▼
                 la app (Rust, mcp.rs) ──emite "doji:mcp"──► la ventana (TS, apps/native/aiApps.ts)
                       ▲                                        │ invoke mcp_take(id) → true
                       └────── invoke mcp_answer(id, mensaje) ◄─┤ un McpServer por sesión
                                                                ▼
                                                 core: state.json, Drive, plan de alertas, interfaz
```

- Las herramientas corren en la ventana porque core vive ahí (caché, indicadores, Drive). Lo que cambia la IA entra por `doji.api` como lo que cambia la interfaz: se ve en la página en unos segundos, va a Drive, llega al plan de alertas de Rust y «Quit doji» espera a que se guarde.
- El puente es la propia app con `--mcp` (`bridge.rs`): no abre ventana ni arranca Tauri, y por su salida solo escribe JSON-RPC; lo demás va a la salida de errores. Busca la carpeta de datos con las reglas de `packages/core/appDataFolder.ts` (los casos de `dataFolderCases.json` los pasan los tests de TypeScript y los de Rust) o con `DOJI_DATA_DIR`.
- La puerta (`mcp.rs`) escucha solo en `127.0.0.1`, en un puerto que elige el sistema, y escribe `mcp.json` (puerto, token y `pid`) en la carpeta de datos con permisos `0600`; lo borra al salir si sigue siendo suyo. Rechaza otro `Host` (403), cualquier `Origin`, que es lo que mandan los navegadores (403), lo que no sea `POST /mcp` (404 y 405), un token distinto (401), lo que no sea `application/json` (415), una petición sin sesión (400) y un cuerpo sin longitud (411) o de más de 4 MiB (413).
- Si la página no recoge una petición en 15 s (la ventana oculta puede dormirse), la puerta contesta 503 y la IA recibe un error claro; la petición no se ejecuta más tarde. Una petición ya recogida puede tardar hasta 5 minutos (un `scan_watchlist` grande con Yahoo lento) y, si no, da 504.
- Si doji no está abierto, el puente lo abre oculto (`--hidden`, como al iniciar sesión), sin que la aplicación de IA lo cierre con su grupo de procesos, y espera hasta 60 s a su puerta. Como mucho lo abre una vez cada 2 minutos. Si la petición ya había salido y doji se cierra sin contestar (por ejemplo, con «Quit doji»), no la repite ni abre doji: la IA recibe un error, porque el cambio podría hacerse dos veces.
- La app imprime `mcp: listening on 127.0.0.1:<puerto>`, `mcp: the page did not take a request in 15 s` y `mcp: stopped`.
- "Settings" › "Accounts" › "Connect your AI" enseña el texto que hay que pegar en cada aplicación, con la ruta de la app (`mcp_command`; en Linux, la del AppImage si lo es).
- **Probar `--mcp` siempre con `DOJI_DATA_DIR`**: sin ella, el puente leería la carpeta de tu doji real y, si no hubiera `mcp.json`, arrancaría la app compilada sobre ella. `npm run smoke:native` lo hace así.

## Traer los datos del doji del repositorio

En la app, "Settings" › "Configuration" › "Import settings…", elige el `data/state.json` de la carpeta de tu doji del repositorio, mira lo que trae y lo que hay ahora, y pulsa "Replace". Las claves de Telegram y de las fuentes de reserva no están en ese archivo (`data/telegram.json` y `data/backup.json`): hay que ponerlas otra vez en "Settings" › "Data" y "Alerts". Más detalle en la [guía](../../docs/guia.md#configuración).

Con Google Drive, entrar con la misma cuenta trae la copia de Drive sin preguntar si la app aún no tiene configuración, y pregunta cuál conservar si ya tiene.

## Entrar con Google

«Sign in with Google» (en la barra o en «Settings» › «Accounts») abre la página de Google en el navegador del sistema, no en la ventana, con el mismo cliente «App de escritorio» del proyecto de Google de doji que usa la web (`packages/core/googleClient.ts`) y la misma sincronización con Drive (`packages/core/googleSync.ts`). La vuelta es `http://127.0.0.1:<puerto>/oauth/google`:

1. Al pedir entrar, Rust (`src-tauri/src/google.rs`) empieza a escuchar en `127.0.0.1`, en un puerto que da el sistema, y core lo pone como `redirect_uri` (`ports.googleReturn`).
2. Al llegar el navegador, Rust enseña la ventana y la pone delante, aunque estuviera cerrada, y se la da a la página (`doji:google-return`). La página comprueba el `state`, cambia el código por los permisos y le devuelve a Rust la tarjeta del resultado.
3. Rust contesta al navegador con un `303` a `/oauth/google/done?result=…`, para que el código no se quede en la dirección, y sirve allí la tarjeta, con el pie «You can close this tab.» en vez del botón de volver a doji: el puerto se cierra enseguida y no hay forma de abrir doji desde el navegador.
4. Una vuelta con un `state` equivocado recibe «This sign-in link has expired» y la app sigue esperando la buena.

Deja de escuchar cuando ha contestado la vuelta buena, cuando se cancela o se cierra la sesión, o a los 10 minutos. Escucha solo en `127.0.0.1`, nunca en `0.0.0.0` ni en `::`, y rechaza lo que no pida ese `Host`. La sesión queda en `google.json`, en la carpeta de datos, con permisos `0600`.

## Actualizaciones

La app instalada se actualiza sola con el [actualizador de Tauri](https://v2.tauri.app/plugin/updater/) (`src-tauri/src/updates.rs`). Busca `https://github.com/dojicharts/doji/releases/latest/download/latest.json` un minuto después de arrancar y cada 6 horas. Una release con sufijo (`v0.2.0-prueba`) es prerelease y esa dirección nunca la sirve.

- Solo instala lo que firmó doji: la clave pública está en `tauri.conf.json` y la privada solo en los secretos de GitHub Actions. Además, la firma lleva la versión que anuncia (`requireSignedVersion`), así que no se puede ofrecer una versión vieja con la firma de otra.
- En macOS (`.app`) y con el `.AppImage` la instala nada más descargarla: la app sigue funcionando y la versión nueva se abre cuando vuelve a arrancar.
- En Windows (instalador NSIS), con el `.deb` y con el `.rpm` instalar interrumpe (el instalador de Windows cierra doji; el `.deb` y el `.rpm` piden la contraseña de administrador), así que la deja descargada y la instala al reiniciar o al salir con «Quit doji» desde el icono de la bandeja, cuando la página ya ha guardado. Al salir, en Windows doji no se vuelve a abrir solo; con el `.deb` y el `.rpm` la ventana se oculta mientras el sistema pide la contraseña.
- Cuando una versión queda instalada o lista, una notificación del sistema lo dice, con el texto que toca a cada caso y en el idioma de la app, y la barra de arriba enseña una franja con «What's new», «Restart» y una × (`packages/ui/components/TopBar/UpdateNotice.tsx`). El enlace a las notas se forma con la versión, que va firmada, y no con las `notes` de `latest.json`, que no.
- «Restart» sigue el camino de «Quit doji», instala lo que estuviera pendiente y vuelve a abrir doji con la ventana: repite los argumentos del arranque menos `--hidden`. En Windows lo vuelve a abrir el instalador; en los demás, doji. Con el `.deb` y el `.rpm`, si la instalación falla (por ejemplo, no das la contraseña), doji se abre igual, en la versión que tenía. En Windows solo se vuelve a abrir si el instalador termina bien o si no llega a lanzarse: si se cancela o falla una vez lanzado, doji se queda cerrado.
- Una copia que no viene de un instalador (el binario suelto) comprueba la firma y no instala nada. En Linux, como el binario suelto no tiene paquete y la release no ofrece una actualización genérica, ni siquiera la encuentra: imprime `updates: check failed: …` cada 6 horas.
- No busca nada en `npm run native`, con `DOJI_OFFLINE=1` ni con `DOJI_TEST_HOOKS=1` (salvo `DOJI_UPDATES_URL`).
- La ventana no puede buscar ni instalar actualizaciones: no tiene ningún permiso del actualizador y solo lo hace Rust. Solo puede preguntar qué versión espera un reinicio, pedirlo y dar los textos de la notificación.
- Lo cuenta en la salida: `updates: off (<motivo>)`, `updates: up to date (<versión>)`, `updates: <versión> found (running <versión>)`, `updates: <versión> installed, opens next time`, `updates: <versión> ready, installs on quit`, `updates: installing <versión> before quitting`, `updates: <versión> installed`, `updates: restarting into <versión>`, `updates: <versión> rejected: <motivo>`, `updates: <versión> not installed: <motivo>`, `updates: <versión> verified, not installed: <motivo>`, `updates: notification failed: <motivo>` y `updates: check failed: <motivo>`.
- Si una instalación falla (por ejemplo, el archivo está en una carpeta de solo lectura o no das la contraseña), no lo reintenta hasta la próxima vez que abras doji.
- La 0.1.0 no trae el actualizador: pasar de ella a la primera versión que lo trae se hace a mano, descargando el instalador.

## Guardar archivos

La ventana no puede descargar archivos: WebKit, WebView2 y WebKitGTK no hacen lo mismo con un enlace de descarga, y la página libera el archivo enseguida. Por eso «Export settings», «Export as CSV», «Export for TradingView» y la cámara del gráfico («Save image») no descargan: la página le da a Rust el nombre y el contenido (`saveFile` en `tauri/desktop.ts`, que lo pasa en base64 al comando `save_file`) y Rust (`src-tauri/src/saving.rs`) hace el resto, igual en los tres sistemas:

1. Abre el diálogo de guardar del sistema, en la carpeta de Descargas, con el nombre ya puesto y la extensión del archivo. Si se cancela, no se guarda nada.
2. Escribe el archivo directamente en el sitio elegido, sin crear otros archivos a su lado, y lo sincroniza con el disco. Si la escritura falla, borra lo escrito: el archivo queda entero o no queda.
3. Solo abre un diálogo a la vez: otro clic mientras hay uno abierto no abre otro.
4. Si no puede escribir, enseña un diálogo de error con el motivo.

En la web, `packages/ui` sigue descargando como siempre: solo usa `saveFile` si la app de escritorio lo da.

## Cómo cierra

Solo «Quit doji», Cmd+Q y «Restart» (arriba) salen de verdad: la app no sale de inmediato, avisa a la página, esta guarda lo pendiente (los ajustes y la vista del gráfico) y, cuando la escritura ha terminado, le dice a Rust que salga. Si la página no contesta, sale a los 5 segundos. En macOS, Cmd+Q es un elemento del menú propio, porque el de serie sale sin preguntar. Al ocultar la ventana la página también guarda lo pendiente, porque ya no puede fiarse de que se despierte.

## Seguridad

La página tiene una política de contenido estricta (`tauri.conf.json`): solo carga lo suyo, y todo lo que sale a internet lo hace por los plugins de Tauri (`plugin-http` y `plugin-websocket`), que solo conocen los servidores de los que doji pide datos (`src-tauri/capabilities/default.json`). Mientras entras con Google, escucha en `127.0.0.1`, en un puerto que elige el sistema y como mucho 10 minutos (arriba). Para ello la ventana también puede llamar a `oauth2.googleapis.com` y `www.googleapis.com`; la página de Google, `accounts.google.com`, nunca se pide desde la ventana: se abre en el navegador. Mientras está abierta, escucha además para las aplicaciones de IA, también solo en `127.0.0.1`, con un token que solo puede leer tu usuario (`mcp.json`, `0600`): es el mismo acceso que leer `state.json`. El plugin del diálogo de guardar solo se usa desde Rust, y la ventana no tiene permiso para abrir diálogos ni para tocar archivos: solo puede pedir a la app que guarde el archivo que ella misma acaba de generar, y es la persona la que elige dónde. La ventana nunca sale de doji: un enlace de una noticia, de la web de una empresa o el logo de TradingView se abre en el navegador del sistema.

## Lo que aún no hace

- Firma de pago de Apple y Microsoft: no se compra ([PENDIENTES.md › No pagar nunca](../../PENDIENTES.md#no-pagar-nunca)).
- Pruebas en Windows y Linux reales ([#61](https://github.com/dojicharts/doji/issues/61)).

Limitaciones conocidas, sin incidencia propia:

- En Windows y Linux, el puente de las aplicaciones de IA y la ventana dormida no se han probado en sistemas reales ([#61](https://github.com/dojicharts/doji/issues/61)); `npm run smoke:native` pasa los pasos de MCP en el workflow de publicación.
- En GNOME, el icono de la bandeja necesita la extensión AppIndicator.
- Con el `.deb` o el `.rpm`, la actualización pide la contraseña de administrador al reiniciar o al salir con «Quit doji»; si no la das, vuelve a pedirla la próxima vez que reinicies o salgas, tras otra búsqueda.
- En Mac, la actualización puede no instalarse si la app se abre desde el `.dmg` o desde Descargas (macOS la ejecuta desde una copia aislada): lo reintenta la próxima vez que abras doji. Si la app instalada no es tuya (la instaló otra cuenta de administrador), el sistema pide la contraseña de administrador un minuto después de abrir doji.
- En Windows, las notificaciones salen con el nombre de doji solo si está instalado con el instalador (su acceso directo del menú Inicio le da a Windows el identificador de la app). El `.exe` compilado a mano las manda desde `target\release` como «Windows PowerShell», y copiado a otra carpeta no las enseña. Falta verlas en un Windows de verdad ([#61](https://github.com/dojicharts/doji/issues/61)).
- El aviso de Telegram una sola vez entre varios ordenadores con Drive no llega a la app: Rust lo manda directamente, así que con la misma alerta en otro ordenador con Drive el aviso puede llegar dos veces.
- Con el idioma en español, el texto de las notificaciones de alertas del sistema sigue en inglés, igual que los menús que macOS pone a la app por defecto (Edit, Window…); el menú de la bandeja y «Quit doji» sí cambian de idioma.
- Con la ventana abierta hay dos conexiones con Yahoo: la de la página, para enseñar los precios, y la de Rust, para las alertas.
- Una salida ordenada por el sistema (Salir desde el Dock, cerrar la sesión, Monitor de Actividad) no espera a que se guarde: solo Cmd+Q, «Quit doji» y «Restart» esperan.
- Las claves no están en el llavero del sistema.
