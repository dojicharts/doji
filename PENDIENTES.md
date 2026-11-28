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
2. **Apps para Mac, Windows, Linux, Android e iOS**, que se instalan con doble clic (o desde la tienda) y se actualizan solas.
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

- **Qué:** la base común, el servidor del repo, las apps y la web viven en `giansegura/doji`, en carpetas separadas (ver fase 3).
- **Por qué no un repo por app:**
  - El 90 % del código es el mismo en todas: gráficos, indicadores, listas, alertas, sincronización.
  - Con varios repos, cada arreglo habría que llevarlo a cinco sitios, y las versiones se desincronizarían.
  - Con uno solo, un cambio se prueba en todas las plataformas en la misma PR y todas salen con la misma versión.

### Tauri 2 para las cinco apps

- **Qué:** [Tauri 2](https://v2.tauri.app) envuelve la interfaz web de doji (React) en una app nativa para Mac, Windows, Linux, Android e iOS, desde **un solo proyecto**.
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

### La web de presentación, en GitHub Pages y desde el propio repo

- **Qué:** una carpeta `site/` en el repo, publicada con GitHub Actions.
- **Por qué:** es gratis, no hay servidor y se actualiza con cada cambio en `main`.
- Hoy la portada y la privacidad están en la rama `gh-pages` (<https://giansegura.github.io/doji/>), porque Google las necesitaba ya. Se pasarán a `site/` en la fase 2.

### No pagar nunca

- La app, la web, el alojamiento, las compilaciones y las actualizaciones son gratis: GitHub Pages, GitHub Actions y GitHub Releases no cuestan nada en un repo público.
- Lo único que no se puede tener gratis son las firmas de Apple y Microsoft y las tiendas de pago. Ver «Decisiones pendientes».

## Decisiones pendientes

Hay que decidirlas antes de llegar a la fase indicada.

1. **iOS (antes de la fase 6).**
   - Publicar en iPhone exige la cuenta de desarrollador de Apple, que cuesta 99 $ al año. Sin ella no hay forma de que la gente lo instale: fuera de la App Store solo existen apps de prueba que caducan cada 7 días.
   - Opciones: pagar la cuenta, o no hacer versión de iOS.
   - Esa misma cuenta permite firmar la app de Mac. Sin ella, la de Mac funciona igual, pero el usuario ve un aviso la primera vez (ver fase 4).
2. **Android en Google Play (antes de la fase 5).**
   - Play cuesta 25 $ una sola vez.
   - Gratis: el instalador (APK) en GitHub Releases, y F-Droid, la tienda de apps libres, que la marcaría como «usa un servicio de red no libre» por Yahoo.
3. **El nombre y la dirección de la web (antes de la fase 2).**
   - Gratis: `giansegura.github.io/doji`. O crear una organización de GitHub, que también es gratis, para tener algo como `doji-app.github.io` (hay que ver qué nombre está libre).
   - Un dominio propio (`doji.app`) cuesta unos 10–20 € al año.
   - Hay que mirar también que «doji» no choque con otra app en las tiendas.
4. **Idioma (antes de la fase 2).**
   - Hoy la interfaz está en inglés y la documentación en español.
   - Para un público mundial propongo: interfaz en inglés y español (con selector), y web y guía en los dos idiomas.

---

## Fase 0: cerrar el inicio de sesión con Google (PR #25)

Objetivo: que entrar con Google y sincronizar por Drive funcione de verdad para cualquiera que descargue doji.

- [x] Crear el proyecto de Google Cloud `doji-516116`: Drive API activada, permiso `drive.file` y cliente de escritorio.
- [x] Portada y política de privacidad públicas (rama `gh-pages`), que Google exige para publicar la app.
- [x] Primer inicio de sesión real: funciona, y Google acepta la vuelta a `/oauth/google`.
- [ ] En «Información de la marca»: página principal `https://giansegura.github.io/doji/`, privacidad `https://giansegura.github.io/doji/privacidad` y dominio autorizado `giansegura.github.io`. Guardar.
- [ ] En «Público», «Publicar app» (estado «En producción»). Mientras siga en «Prueba», la sesión caduca a los 7 días y solo entran los usuarios de prueba.
- [ ] Prueba con dos ordenadores (en local: dos doji en los puertos 4781 y 4782, con datos separados):
  - el segundo trae la configuración de Drive sin preguntar;
  - un cambio en uno llega al otro en un minuto como mucho;
  - con dos copias distintas, pregunta cuál quedarse.
- [ ] Meter el ID y el secreto del cliente en `server/googleClient.ts`. Si GitHub avisa de «secreto detectado», marcarlo como falso positivo: Google no trata como secreto el de una app de escritorio.
- [ ] Mergear la PR #25.
- [ ] Probar lo que solo se probó con un Google falso:
  - [ ] Sin conexión: cambiar algo, reconectar y que se suba.
  - [ ] Cerrar sesión y volver a entrar: ¿se sigue viendo el mismo archivo con `drive.file` o se crea una segunda carpeta `doji`?
  - [ ] Que el `md5Checksum` de Drive coincida con el del texto subido (si no, la primera vez pregunta aunque las copias sean iguales).
  - [ ] Ordenador que se duerme, pérdida de Wi-Fi, `npm run dev` y copias de más de 5 MB.

**Hecha cuando:** cualquiera que descargue doji puede entrar con su cuenta de Google y ver sus datos en dos ordenadores.

## Fase 1: todo al día (Node 26 y dependencias)

Objetivo: que doji use el Node LTS más reciente y la última versión de cada dependencia, y que se mantenga así sin esfuerzo.

**Por qué ahora:** Node 22 deja de recibir parches de seguridad en abril de 2027. Node 26 («Lithium») es la LTS activa desde octubre de 2026. Cuanto antes se cambie, menos cuesta. Ningún código de doji depende de Node 22: el 22 solo está en el CI, en `@types/node` y en el README.

- [ ] **Fijar Node 26 en todas partes:**
  - `"engines": { "node": ">=26" }` en `package.json`;
  - un `.nvmrc` con `26`, para que `nvm use` y los editores elijan la versión sola;
  - `node-version: '26'` en los dos trabajos de `.github/workflows/ci.yml`;
  - «Necesitas Node 26» en el README y en la guía.
- [ ] **Actualizar las dependencias con salto de versión mayor**, que pueden romper cosas: `@types/node` 22 → 26 y `jsdom` 29 → 31. Leer sus notas de cambios, ajustar el código y pasar los tests.
- [ ] **Actualizar el resto a la última versión:** `@types/react`, `styled-components`, `vite` y `vitest`. Revisar que nada quede en `^` por debajo de lo instalado.
- [ ] **Usar lo que Node 26 ya trae** y nos ahorra dependencias o código propio. Por ejemplo, comprobar si `tsx` sigue haciendo falta, porque Node 26 ejecuta TypeScript directamente. Hacerlo solo si se simplifica algo y los tests lo confirman.
- [ ] **Comprobar:** `npm test` (unos 2000 tests), `npm run build` y `npm run smoke` en verde con Node 26, y arrancar doji a mano para mirarlo.
- [ ] **Que se mantenga al día solo:** activar Dependabot en el repo, gratis, con actualizaciones semanales agrupadas en una sola PR. El CI dice si rompen algo.

**Hecha cuando:** doji arranca y pasa todos los tests con Node 26, sin dependencias desactualizadas, y Dependabot propone las nuevas cada semana.

## Fase 2: la web de presentación

Objetivo: una web clara donde cualquiera entienda qué es doji y lo descargue para su sistema.

- [ ] **Mover la web a `site/`** en `main` y publicarla con GitHub Actions (Settings, Pages, Source «GitHub Actions»). Borrar después la rama `gh-pages`.
  - Mantener las direcciones `/doji/` y `/doji/privacidad`, porque Google las tiene apuntadas.
  - Lección de cornercase-gpui: con la fuente «Deploy from a branch», GitHub intenta compilar con Jekyll y falla; con «GitHub Actions» no pasa.
- [ ] **Diseño propio**, no una plantilla (usar la skill de frontend-design). Debe tener:
  - qué es doji, en una frase y una captura o un vídeo corto;
  - lo que hace gratis y en otras plataformas es de pago: indicadores, alertas a Telegram, dibujos, IA por MCP, varios gráficos…;
  - **un botón de descarga que detecta el sistema** («Descargar para Mac») y debajo los demás sistemas;
  - mientras no haya apps (fases 4–6), la descarga lleva a las instrucciones del repo;
  - enlaces a la guía, a la privacidad y al código.
- [ ] **Capturas reales** de doji con `npm run shot`, que ya existe, en claro y oscuro.
- [ ] **La guía en la web:** pasar `docs/guia.md` a páginas de la web, para que no haya que ir a GitHub a leerla.
- [ ] **Página «Primeros pasos»**: instalar, primer gráfico, crear una lista, una alerta a Telegram y conectar tu IA.
- [ ] **Avisos legales:** «No es una recomendación de inversión» y «Los datos vienen de Yahoo Finance y pueden fallar o llegar con retraso». Ya están en el README; llevarlos a la web.
- [ ] **Que se encuentre:** título y descripción para buscadores, imagen para cuando se comparte el enlace e icono.

**Hecha cuando:** la web está en `site/`, se publica sola al mergear en `main` y alguien que no programa entiende qué es doji y cómo conseguirlo.

## Fase 3: preparar el código para varias apps

Objetivo: separar lo que es común de lo que depende de cada plataforma. Hoy todo cuelga de un servidor Node que corre en tu ordenador. En un móvil no hay Node, así que la lógica tiene que poder funcionar también sin él.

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
│   ├── native/    Tauri 2: Mac, Windows, Linux, Android e iOS
│   └── mcp/       el servidor MCP
└── site/          la web de presentación
```

- [ ] **Prueba previa (spike):** antes de mover nada, una app de Tauri mínima que pida a Yahoo el histórico de AAPL y lo pinte, en Mac y en un emulador de Android. Confirma lo que da por hecho todo el plan: que Yahoo responde a la app sin servidor intermedio. También el *streaming* de precios en vivo, que va por WebSocket. Si falla, se replantea aquí, no en la fase 5.
- [ ] **Sacar la lógica a `packages/core`** detrás de «puertos» (interfaces) para todo lo que hoy es de Node:
  - **pedir datos** (HTTP y WebSocket): con `fetch` en Node y con el cliente de Tauri en las apps;
  - **guardar archivos** (`state.json`, caché): con disco en Node y con el almacenamiento de la app en Tauri;
  - **claves secretas** (Telegram, Twelve Data, sesión de Google): hoy en archivos de `data/`; en las apps, en el llavero del sistema (Keychain, Credential Manager, Keystore);
  - **reloj y temporizadores**, para que los tests no cambien.
- [ ] **Que la interfaz no sepa con quién habla:** hoy llama a `/api/…` por HTTP. Crear un «cliente de doji» con dos implementaciones: por HTTP (servidor del repo) y en el mismo proceso (apps, donde core corre dentro de la app).
- [ ] **Carpeta de datos por sistema:** hoy es `./data`. En las apps irá donde cada sistema guarda los datos de las aplicaciones (`~/Library/Application Support/doji` en Mac, `%APPDATA%\doji` en Windows, `~/.local/share/doji` en Linux). En el repo seguirá siendo `./data`.
- [ ] **Interfaz para móvil:** hoy está pensada para pantalla grande. Diseñar la versión de móvil (lista y gráfico a pantalla completa, menús táctiles, dibujar con el dedo). Es la tarea más grande de la fase: diseñarla primero y construirla después.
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

**Hecha cuando:** alguien que no programa descarga doji desde la web en Mac, Windows o Linux, lo abre, ve gráficos, le llegan alertas con la ventana cerrada y se actualiza solo.

## Fase 5: Android

- [ ] **Compilar para Android** con Tauri 2 (mismo proyecto de `apps/native`), con la interfaz de móvil de la fase 3.
- [ ] **Entrar con Google en Android:** necesita un cliente de Google de tipo «Android» (nombre del paquete y huella SHA-1 de la firma) en el proyecto `doji-516116`.
- [ ] **Alertas en el móvil:** Android no deja a las apps trabajar en segundo plano todo lo que quieran (como mucho, cada 15 minutos con WorkManager). Propuesta:
  - notificación en el móvil cuando salta una alerta, con la comprobación cada 15 minutos con la app cerrada;
  - las alertas «al momento» siguen siendo cosa de la app de escritorio.
  - Explicarlo así en la web para que nadie se lleve sorpresas.
- [ ] **Distribución** según la decisión pendiente 2: APK firmado en GitHub Releases (gratis), F-Droid (gratis) y Google Play (25 $ una vez).
- [ ] **Probar** en un móvil Android real, además del emulador.

## Fase 6: iOS (solo si se decide pagar la cuenta de Apple)

- [ ] Cuenta de desarrollador de Apple (99 $ al año).
- [ ] Compilar para iOS con Tauri 2. Hace falta un Mac con Xcode, y ya lo tenemos.
- [ ] Cliente de Google de tipo «iOS» (ID del paquete).
- [ ] **Alertas:** iOS es aún más estricto que Android en segundo plano y decide él cuándo dejar trabajar a la app. Contar solo con notificaciones «cuando se pueda» y decirlo claramente.
- [ ] TestFlight para probar y luego la App Store.
- [ ] **Riesgo de rechazo:** Apple revisa cada app. Una app de finanzas que usa datos de Yahoo por una vía no oficial puede ser rechazada. Preparar la respuesta (los datos los pide el usuario desde su dispositivo, como un navegador) y tener el respaldo de Twelve Data con clave propia.

## Fase 7: mantenerlo vivo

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

- [ ] Mezclar campo a campo en vez de «gana el último cambio sobre todo». Hoy un cambio hecho sin conexión, o mientras Google va lento, puede pisar otro más nuevo de Drive.
- [ ] Avisar de que los dispositivos tienen versiones de doji distintas: una versión antigua borra los campos que no conoce y puede subir sus valores por defecto. Con las actualizaciones automáticas de la fase 4 pasará menos, pero hay que avisar igual.
- [ ] Cerrar sesión en un ordenador cierra la sesión en todos, porque Google retira el permiso entero. Valorar cerrar sesión solo en local y dejar «Retirar el permiso» como opción aparte.
- [ ] El aviso de «tu configuración se sustituyó» al abrir doji solo sale si el servidor no se ha reiniciado desde entonces. Guardarlo en disco.
- [ ] Un `state.json` editado a mano con contenido raro se lee como valores por defecto y se puede subir. Validarlo antes.
- [ ] Copias de más de 5 MB: no están soportadas.

## Panel de Settings

- [ ] Sale «Syncing…» un momento cada minuto: que no parpadee.
- [ ] «Offline» no desaparece hasta reabrir el panel.
- [ ] Las acciones que cambian la vista de Google pierden el foco del teclado.

---

## Riesgos que hay que tener presentes

| Riesgo | Qué pasaría | Cómo se reduce |
|---|---|---|
| Yahoo cambia o corta su acceso | Falla para todos a la vez | Respaldo con claves gratuitas, aviso dentro de la app, arreglo rápido con actualizaciones automáticas (fases 4 y 7) |
| Avisos de «app no identificada» en Mac y Windows | Parte de la gente no se atreve a abrirla | Instrucciones con capturas en la web; pagar las firmas solo si se decide |
| Límites del móvil en segundo plano | Alertas con retraso en el móvil | Decirlo claramente; las alertas al momento, en el escritorio |
| Rechazo en la App Store | No hay versión de iOS | Respuesta preparada; se decide en la fase 6 |
| Cinco plataformas para una persona | Mucho trabajo de mantenimiento | Un solo repo y un solo proyecto de Tauri; compilaciones y publicación automáticas |

## Historial

- **28/11/2026:** decidido el objetivo: app instalable para cinco plataformas, sin coste, más una web de presentación. Descartada la web con cuentas por los datos de Yahoo (CORS, licencias y coste).
