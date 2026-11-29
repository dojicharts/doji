# Pendientes de doji

El plan de trabajo de doji y todo lo que falta por mejorar, en un solo sitio.

**Cómo se usa este archivo**

- Las fases van en orden: cada una se apoya en la anterior. Dentro de cada fase, las tareas también van en orden.
- Cada tarea dice qué hay que hacer, por qué y cómo se sabe que está hecha.
- Cuando una tarea se termina, se marca `[x]` en la misma PR que la hace. Cuando se cierra una fase entera, se borra su sección y se apunta en el historial de abajo.
- Las decisiones ya tomadas no se vuelven a discutir salvo que cambie algo; si cambia, se edita aquí con el motivo.

---

## El objetivo

doji es una app que cada persona instala en su dispositivo y puede usar siempre, gratis, sin cuentas obligatorias y sin depender de ningún servidor nuestro. Los datos de bolsa los pide el dispositivo de cada usuario.

A donde queremos llegar:

1. **Una web de presentación** en GitHub Pages: qué es doji, capturas, descarga para cada sistema, guía y privacidad.
2. **Apps para Mac, Windows y Linux**, que se instalan con doble clic y se actualizan solas. Android e iOS quedan aparcados (ver «Aparcado»), pero todo se hace de forma que añadirlos más adelante no obligue a rehacer nada.
3. **La versión del repo sigue existiendo** para quien programa: `git clone`, `npm install`, `npm start`.
4. **Todo al día:** Node LTS más reciente y las últimas versiones de cada dependencia.
5. **Los mismos datos en todos tus dispositivos**, entrando con Google (tu configuración va a tu Drive).

## Decisiones tomadas

### doji se instala; no es una web con cuentas

- **Qué:** cada usuario tiene doji en su dispositivo, y es ese dispositivo el que pide los precios.
- **Por qué:**
  - Una web pública no puede pedir los precios a Yahoo desde el navegador: Yahoo no da el permiso que los navegadores exigen para leer datos de otro sitio (CORS; comprobado el 28/11/2026).
  - Pedirlos desde un servidor nuestro haría que Yahoo lo bloqueara y sería redistribuir sus datos.
  - Los datos con licencia cuestan dinero cada mes, y la norma es no pagar nunca.
- **Consecuencia:** una app instalada no tiene ese límite del navegador, así que cada usuario sigue usando Yahoo desde su casa, como hoy.

### Un solo repositorio para todo (monorepo)

- **Qué:** la base común, el servidor del repo, las apps y la web viven en `dojicharts/doji`, en carpetas separadas (ver fase 3).
- **Por qué no un repo por app:**
  - El 90 % del código es el mismo en todas: gráficos, indicadores, listas, alertas, sincronización.
  - Con varios repos, cada arreglo habría que llevarlo a cinco sitios, y las versiones se desincronizarían.
  - Con uno solo, un cambio se prueba en todas las plataformas en la misma PR y todas salen con la misma versión.

### Tauri 2 para las apps

- **Qué:** [Tauri 2](https://v2.tauri.app) envuelve la interfaz web de doji (React) en una app nativa para Mac, Windows y Linux. **El mismo proyecto** sirve para Android e iOS si algún día se retoman.
- **Por qué Tauri y no lo demás:**

  | Opción | Escritorio | Móvil | Tamaño | Por qué no |
  |---|---|---|---|---|
  | **Tauri 2** | Sí | Sí | ~10–20 MB | Elegida |
  | Electron | Sí | No | ~120 MB | No hace móvil: habría que mantener otra tecnología para Android e iOS |
  | Capacitor | Regular | Sí | Medio | Pensado para móvil; el escritorio queda cojo |
  | React Native | No | Sí | Medio | Habría que reescribir la interfaz entera |

- Tauri usa Rust para la parte nativa, que ya conocemos por cornercase.
- Pide los datos con su propio cliente HTTP, al que no le afecta la regla del navegador.
- Trae de serie actualizaciones automáticas, firmadas con una clave propia gratuita.

### La web de presentación, en GitHub Pages

- **Qué:** el repo `dojicharts/dojicharts.github.io` (ver la decisión de `dojicharts`).
- **Por qué:** es gratis, no hay servidor y se actualiza con cada cambio en `main`.
- La portada y la privacidad ya están publicadas allí (<https://dojicharts.github.io/>), porque Google las necesitaba para publicar la app.

### La organización `dojicharts` y su web

- **Qué:** una organización de GitHub gratuita, `dojicharts`. El repo pasa a `dojicharts/doji`, y la web se publica en `https://dojicharts.github.io`. Decidido el 28/11/2026.
- **Por qué:**
  - es gratis;
  - la dirección es corta y dice lo que es, en vez de colgar de un usuario personal;
  - el proyecto queda listo por si algún día lo mantiene más gente.
  - Al mover el repo, GitHub redirige solo los enlaces y los `git clone` antiguos.
- **La web va en su propio repo,** `dojicharts/dojicharts.github.io`, porque GitHub solo publica la raíz de `dojicharts.github.io` desde un repo con ese nombre. Es la única excepción al repo único. La web enlaza a las descargas de `dojicharts/doji` (GitHub Releases), así que no hace falta copiar nada entre los dos repos.

### Idioma: inglés y español

- La interfaz de doji, en inglés y en español, con selector y eligiendo por defecto la del sistema.
- La web y la guía, en los dos idiomas.

### No pagar nunca

- La app, la web, el alojamiento, las compilaciones y las actualizaciones son gratis: GitHub Pages, GitHub Actions y GitHub Releases no cuestan nada en un repo público.
- Lo único que no se puede tener gratis son las firmas de Apple y Microsoft, y por eso las apps de escritorio dan un aviso la primera vez (fase 4).

## Decisiones pendientes

Ninguna por ahora.

---

## Fase 0: cerrar el inicio de sesión con Google (PR #25)

Objetivo: que entrar con Google y sincronizar por Drive funcione de verdad para cualquiera que descargue doji.

- [x] Crear el proyecto de Google Cloud `doji-516116`: Drive API activada, permiso `drive.file` y cliente de escritorio.
- [x] Portada y política de privacidad públicas, que Google exige para publicar la app.
- [x] Organización `dojicharts` creada, repo movido a `dojicharts/doji` y portada y privacidad en `https://dojicharts.github.io` (repo `dojicharts/dojicharts.github.io`). La rama `gh-pages` vieja de `doji` está borrada.
- [x] Primer inicio de sesión real: funciona, y Google acepta la vuelta a `/oauth/google`.
- [x] En «Información de la marca»: página principal `https://dojicharts.github.io/`, privacidad `https://dojicharts.github.io/privacidad` y dominio autorizado `dojicharts.github.io`. Guardar.
- [x] En «Público», «Publicar app» (estado «En producción»). Mientras siga en «Prueba», la sesión caduca a los 7 días y solo entran los usuarios de prueba.
- [ ] Si al publicar Google pide verificar la marca: verificar `dojicharts.github.io` en Google Search Console (gratis, con un archivo HTML en el repo de la web) y enviar la marca a revisión desde «Centro de verificación». Con solo `drive.file` no hace falta la revisión de permisos sensibles, que es la larga.
- [x] Prueba con tres «ordenadores» en local (28/11/2026, contra Google de verdad):
  - uno sin configuración trae la de Drive sin preguntar;
  - un cambio en uno llega al otro en segundos, en los dos sentidos;
  - con dos copias distintas pregunta cuál quedarse, y la que no se elige queda en `state.json.bak-…`.
- [x] Meter el ID y el secreto del cliente en `server/googleClient.ts`. GitHub bloquea la subida por «secreto detectado»: se permite como falso positivo, porque Google no trata como secreto el de una app de escritorio.
- [x] Mergear la PR #25.
- [ ] Probar lo que solo se probó con un Google falso:
  - [ ] Sin conexión: cambiar algo, reconectar y que se suba.
  - [ ] Cerrar sesión y volver a entrar: ¿se sigue viendo el mismo archivo con `drive.file` o se crea una segunda carpeta `doji`?
  - [ ] Que el `md5Checksum` de Drive coincida con el del texto subido (si no, la primera vez pregunta aunque las copias sean iguales).
  - [ ] Ordenador que se duerme, pérdida de Wi-Fi, `npm run dev` y copias de más de 5 MB.

**Hecha cuando:** cualquiera que descargue doji puede entrar con su cuenta de Google y ver sus datos en dos ordenadores.

## Fase 1: todo al día (Node 26 y dependencias)

Objetivo: que doji use el Node LTS más reciente y la última versión de cada dependencia, y que se mantenga así sin esfuerzo.

**Por qué ahora:** Node 22 deja de recibir parches de seguridad en abril de 2027. Node 26 («Lithium») es la LTS activa desde octubre de 2026. Cuanto antes se cambie, menos cuesta. Ningún código de doji dependía de Node 22: el 22 solo estaba en el CI, en `@types/node` y en el README.

- [x] **Fijar Node 26 en todas partes:**
  - `"engines": { "node": ">=26" }` en `package.json`;
  - un `.nvmrc` con `26`, para que `nvm use` y los editores elijan la versión sola;
  - `node-version: '26'` en los dos trabajos de `.github/workflows/ci.yml`;
  - «Necesitas Node 26» en el README y en la guía.
- [x] **Actualizar las dependencias con salto de versión mayor**, que pueden romper cosas: `@types/node` 22 → 26 y `jsdom` 29 → 31. Leer sus notas de cambios, ajustar el código y pasar los tests.
- [x] **Actualizar el resto a la última versión:** `@types/react`, `styled-components`, `vite` y `vitest`. Revisar que nada quede en `^` por debajo de lo instalado.
- [x] **Usar lo que Node 26 ya trae** y nos ahorra dependencias o código propio. Por ejemplo, comprobar si `tsx` sigue haciendo falta, porque Node 26 ejecuta TypeScript directamente. Hacerlo solo si se simplifica algo y los tests lo confirman.
  - Comprobado: `tsx` se queda. Node 26 exige la extensión en los imports relativos (salvo en los `import type`, que borra), y en lo que ejecutan el servidor, el MCP y los scripts hay 140 sin ella en 39 archivos. Además, el comando del MCP que la gente ya tiene registrado usa `node_modules/.bin/tsx`.
- [x] **Comprobar:** `npm test` (unos 2000 tests), `npm run build` y `npm run smoke` en verde con Node 26, y arrancar doji a mano para mirarlo.
- [x] **Que se mantenga al día solo:** activar Dependabot en el repo, gratis, con actualizaciones semanales agrupadas en una sola PR. El CI dice si rompen algo.

**Hecha cuando:** doji arranca y pasa todos los tests con Node 26, sin dependencias desactualizadas, y Dependabot propone las nuevas cada semana.

## Fase 2: la web de presentación

Objetivo: una web clara donde cualquiera entienda qué es doji y lo descargue para su sistema.

- [x] **Publicar la web con GitHub Actions** en vez de directamente desde `main`, como estaba. Hizo falta, una sola vez, dar a `gh` el permiso de workflows: `gh auth refresh -h github.com -u giansegura -s workflow`.
  - Lección de cornercase-gpui: con la fuente «Deploy from a branch», GitHub intenta compilar con Jekyll; hoy se evita con un archivo `.nojekyll`, y con Actions deja de hacer falta.
  - Las direcciones `https://dojicharts.github.io/` y `/privacidad` no pueden cambiar: Google las tiene apuntadas.
- [x] **En inglés y español**, con selector y el idioma del navegador por defecto.
- [x] **Diseño propio**, no una plantilla (usar la skill de frontend-design). Debe tener:
  - qué es doji, en una frase y una captura o un vídeo corto;
  - lo que hace gratis y en otras plataformas es de pago: indicadores, alertas a Telegram, dibujos, IA por MCP, varios gráficos…;
  - **un botón de descarga que detecta el sistema** («Descargar para Mac») y debajo los demás sistemas;
  - mientras no haya apps (fases 4–6), la descarga lleva a las instrucciones del repo;
  - enlaces a la guía, a la privacidad y al código.
- [x] **Capturas reales** de doji con `npm run shot`, que ya existe, en claro y oscuro.
- [x] **La guía en la web:** pasar `docs/guia.md` a páginas de la web, en español y en inglés, para que no haya que ir a GitHub a leerla.
- [x] **Página «Primeros pasos»**: instalar, primer gráfico, crear una lista, una alerta a Telegram y conectar tu IA.
- [x] **Avisos legales:** «No es una recomendación de inversión» y «Los datos vienen de Yahoo Finance y pueden fallar o llegar con retraso». Ya están en el README; llevarlos a la web.
- [x] **Que se encuentre:** título y descripción para buscadores, imagen para cuando se comparte el enlace e icono.

**Hecha cuando:** la web está en `dojicharts.github.io`, se publica sola al mergear en su `main` y alguien que no programa entiende qué es doji y cómo conseguirlo.

## Fase 3: preparar el código para varias apps

Objetivo: separar lo que es común de lo que depende de cada plataforma. Hoy todo cuelga de un servidor Node que corre en tu ordenador; la app de escritorio no lleva Node, así que la lógica tiene que poder funcionar también sin él. Además, así queda lista para el móvil si algún día se retoma.

**Cómo está hoy:**

| Carpeta | Qué tiene | ¿Depende de Node? |
|---|---|---|
| `src/` | La interfaz (React, gráficos con lightweight-charts) | No; habla con el servidor por HTTP (`/api/…`) |
| `shared/` | Lógica pura: alertas, indicadores, dibujos, listas, fechas | No; ya es común |
| `server/` | API, caché, alertas, Telegram, Google, proveedores de datos | Sí: usa `fs`, `path`, `os`, `crypto`, `http`, `net` (unos 45 usos) |
| `mcp/` | El servidor MCP para tu IA | Sí; habla con la API de doji |

**Cómo quedaría** (un solo repo, con npm workspaces):

```
doji/
├── packages/
│   ├── core/      la lógica de server/ sin Node: datos, caché, alertas, sincronización
│   ├── ui/        la interfaz de src/
│   └── shared/    lo que hoy está en shared/
├── apps/
│   ├── server/    el doji de siempre: Node + core (npm start)
│   ├── native/    Tauri 2: Mac, Windows y Linux (y móvil, si algún día se retoma)
│   └── mcp/       el servidor MCP
└── (la web vive en dojicharts/dojicharts.github.io)
```

- [ ] **Prueba previa (spike):** antes de mover nada, una app de Tauri mínima que pida a Yahoo el histórico de AAPL y lo pinte en el Mac. Confirma lo que da por hecho todo el plan: que Yahoo responde a la app sin servidor intermedio. También el *streaming* de precios en vivo, que va por WebSocket. Si falla, se replantea aquí y no a mitad de la fase 4.
- [ ] **Sacar la lógica a `packages/core`** detrás de «puertos» (interfaces) para todo lo que hoy es de Node:
  - **pedir datos** (HTTP y WebSocket): con `fetch` en Node y con el cliente de Tauri en las apps;
  - **guardar archivos** (`state.json`, caché): con disco en Node y con el almacenamiento de la app en Tauri;
  - **claves secretas** (Telegram, Twelve Data, sesión de Google): hoy en archivos de `data/`; en las apps, en el llavero del sistema (Keychain, Credential Manager, Keystore);
  - **reloj y temporizadores**, para que los tests no cambien.
- [ ] **Que la interfaz no sepa con quién habla:** hoy llama a `/api/…` por HTTP. Crear un «cliente de doji» con dos implementaciones: por HTTP (servidor del repo) y en el mismo proceso (apps, donde core corre dentro de la app).
- [ ] **Carpeta de datos por sistema:** hoy es `./data`. En las apps irá donde cada sistema guarda los datos de las aplicaciones (`~/Library/Application Support/doji` en Mac, `%APPDATA%\doji` en Windows, `~/.local/share/doji` en Linux). En el repo seguirá siendo `./data`.
- [ ] **Mover el código a la nueva estructura sin cambiar nada de lo que hace:** el doji del repo debe funcionar igual que antes, con los mismos tests en verde.

**Hecha cuando:** `npm start` funciona como siempre, `packages/core` no importa nada de Node y la prueba de Tauri pinta datos de Yahoo.

## Fase 4: apps de escritorio (Mac, Windows y Linux)

Objetivo: descargar, doble clic y listo, sin Node ni terminal.

- [ ] **App de Tauri** en `apps/native` con la interfaz y core dentro.
- [ ] **Alertas con la ventana cerrada:** al cerrar la ventana, doji se queda en la barra de menús (Mac) o en la bandeja del sistema (Windows y Linux) y sigue vigilando las alertas. Opción «Abrir doji al iniciar el ordenador».
  - Comprobar que el sistema no frena las alertas con la ventana oculta. Si las frena, mover la vigilancia a la parte nativa (Rust).
- [ ] **Entrar con Google** desde la app: abre el navegador del sistema y vuelve a la app. Sirve el mismo cliente de escritorio de la fase 0.
- [ ] **MCP con la app:** que tu IA pueda conectarse a la app instalada, no solo al doji del repo. La guía de la web debe explicar cómo.
- [ ] **Instaladores**, compilados por GitHub Actions al publicar una versión (etiqueta `v1.2.3`) y subidos a GitHub Releases:
  - Mac: `.dmg` para Apple Silicon e Intel;
  - Windows: `.msi` o `.exe`;
  - Linux: `.AppImage`, `.deb` y `.rpm`.
- [ ] **Actualizaciones automáticas** con el actualizador de Tauri, firmadas con una clave nuestra, que es gratis. La clave privada va en los secretos de GitHub Actions.
- [ ] **Sin firmas de pago, el primer arranque da un aviso.** La web debe explicar con capturas cómo pasarlo:
  - Mac: «doji no se puede abrir porque es de un desarrollador no identificado». Se abre desde Ajustes del Sistema, «Privacidad y seguridad», «Abrir igualmente».
  - Windows: «Windows protegió tu PC». Se pulsa «Más información» y «Ejecutar de todas formas».
  - Si un día se paga la cuenta de Apple (decisión pendiente 1), el aviso de Mac desaparece.
- [ ] **Pasar los datos del doji del repo a la app:** quien ya use el repo importa su `data/state.json` con un botón, o con Google Drive si ha iniciado sesión.
- [ ] **Probar en los tres sistemas de verdad:** el Mac del centro de mando, Windows en la torre y Linux en el Asus.
- [ ] La web enlaza a la última versión de cada sistema.
- [ ] **Interfaz en inglés y español:** sacar los textos a archivos de traducción, con selector en Settings y el idioma del sistema por defecto. Puede hacerse antes, en cuanto acabe la fase 3.

**Hecha cuando:** alguien que no programa descarga doji desde la web en Mac, Windows o Linux, lo abre, ve gráficos, le llegan alertas con la ventana cerrada y se actualiza solo.

## Fase 5: mantenerlo vivo

- [ ] **Versiones:** numeración `1.2.3`, un `CHANGELOG.md` con lo que cambia en cada versión, en lenguaje de usuario, y la misma versión para todas las plataformas.
- [ ] **Publicar una versión** con una sola acción: etiqueta en git → GitHub Actions compila todo → Release con los instaladores → las apps se actualizan solas → la web enseña la nueva.
- [ ] **Si Yahoo falla para todos:** detectarlo, avisar dentro de la app («Yahoo no responde; usando el respaldo») y poder sacar un arreglo en horas gracias a las actualizaciones automáticas.
- [ ] **Más fuentes de respaldo con clave propia gratuita** además de Twelve Data (Finnhub, Alpha Vantage), con cambio automático entre ellas.
- [ ] Plantillas de incidencias en GitHub (fallo, idea) y una guía corta para quien quiera colaborar.

---

## Fallos conocidos

- [ ] La app se queda en blanco a veces al reconstruir el gráfico (`src/chart/useChart.ts`).
- [ ] Con dos pestañas visibles en el mismo navegador, una se puede quedar bloqueada.
- [ ] Con una configuración de más de unos 60 KB, el último cambio se puede perder al cerrar la pestaña.
- [ ] Con dos ordenadores en marcha, cada alerta llega dos veces a Telegram. Solo uno debería avisar; esto importa aún más con escritorio y móvil a la vez.

## Mejoras de la sincronización con Drive

- [ ] Un ordenador nuevo que entra con Google cuando el Drive está vacío sube los valores por defecto. Si otro sube después los suyos y el nuevo cambia algo antes de verlos (sin conexión o con Google lento), los sustituye sin preguntar. El otro avisa y guarda una copia. Debe volver a preguntar. Va primero en esta lista: la PR #25 se mergeó sabiéndolo (decidido el 29/11/2026).
- [ ] Mezclar campo a campo en vez de «gana el último cambio sobre todo». Hoy un cambio hecho sin conexión, o mientras Google va lento, puede pisar otro más nuevo de Drive.
- [ ] Avisar de que los dispositivos tienen versiones de doji distintas: una versión antigua borra los campos que no conoce y puede subir sus valores por defecto. Con las actualizaciones automáticas de la fase 4 pasará menos, pero hay que avisar igual.
- [ ] Cerrar sesión en un ordenador cierra la sesión en todos, porque Google retira el permiso entero. Decidido el 29/11/2026: «Cerrar sesión» afecta solo a ese ordenador, y «Retirar el permiso» pasa a ser un botón aparte. Al hacerlo, cambiar también la política de privacidad de la web, que hoy dice que «Sign out» retira el permiso.
- [ ] El aviso de «tu configuración se sustituyó» al abrir doji solo sale si el servidor no se ha reiniciado desde entonces. Guardarlo en disco.
- [ ] Un `state.json` editado a mano con contenido raro se lee como valores por defecto y se puede subir. Validarlo antes.
- [ ] Copias de más de 5 MB: no están soportadas.

## Panel de Settings

- [ ] Sale «Syncing…» un momento cada minuto: que no parpadee.
- [ ] «Offline» no desaparece hasta reabrir el panel.
- [ ] Las acciones que cambian la vista de Google pierden el foco del teclado.

## Entrar con Google

- [ ] **Entrar, a la vista.** Hoy solo se puede desde Settings, donde nadie lo busca. Ponerlo en la pantalla principal (por ejemplo, en la barra de arriba): «Sign in» sin sesión y, con sesión, la cuenta y el estado de la sincronización. Sigue siendo opcional y no molesta a quien no quiera usarlo. Dibujarlo y aprobarlo antes de construirlo.
- [ ] **La página de vuelta de Google** («doji is now signed in to Google Drive») es texto suelto sobre blanco. Diseñarla con el aspecto de doji: logo, claro y oscuro, móvil y un botón claro para volver. También cuando algo falla: permiso denegado, enlace caducado o sin conexión.
  - Que vuelva sola a doji si puede, en vez de dejar una pestaña suelta.
  - Que la dirección no se quede con el código de Google a la vista.
  - En los dos idiomas, cuando la interfaz los tenga.

---

## Riesgos que hay que tener presentes

| Riesgo | Qué pasaría | Cómo se reduce |
|---|---|---|
| Yahoo cambia o corta su acceso | Falla para todos a la vez | Respaldo con claves gratuitas, aviso dentro de la app, arreglo rápido con actualizaciones automáticas (fases 4 y 7) |
| Avisos de «app no identificada» en Mac y Windows | Parte de la gente no se atreve a abrirla | Instrucciones con capturas en la web; pagar las firmas solo si se decide |
| Tres sistemas para una persona | Mucho trabajo de mantenimiento | Un solo repo y un solo proyecto de Tauri; compilaciones y publicación automáticas |

## Aparcado: Android e iOS

Decidido el 28/11/2026: por ahora no. Lo que hay que saber para cuando se retome:

- **Tecnología:** el mismo proyecto de Tauri 2 (`apps/native`) compila para Android e iOS. La lógica sin Node de la fase 3 ya sirve.
- **Lo que faltaría:**
  - una interfaz pensada para el móvil (lista y gráfico a pantalla completa, menús táctiles, dibujar con el dedo);
  - clientes de Google de tipo «Android» e «iOS»;
  - probar en móviles reales.
- **Alertas:** los móviles limitan el trabajo en segundo plano (Android deja comprobar cada 15 minutos como mínimo, y el ahorro de batería puede retrasarlo más; iOS, cuando él decide). Las alertas al momento seguirían siendo cosa del escritorio.
- **Coste:**
  - Android se puede publicar gratis (instalador en GitHub Releases o F-Droid); Google Play cuesta 25 $ una vez.
  - iOS exige la cuenta de Apple, 99 $ al año, y Apple podría rechazar una app que usa datos de Yahoo por una vía no oficial.

## Historial

- **28/11/2026:** decidido el objetivo: app instalable, sin coste, más una web de presentación. Descartada la web con cuentas por los datos de Yahoo (CORS, licencias y coste). Primero escritorio (Mac, Windows y Linux); Android e iOS, aparcados. Idioma: inglés y español.
