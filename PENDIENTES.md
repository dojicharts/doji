# Pendientes de doji

El plan de trabajo de doji: el objetivo, las decisiones tomadas y el orden de las tareas. Cada tarea es una incidencia de GitHub.

**Cómo se usa este archivo**

- Cada tarea pendiente es una incidencia de GitHub en `dojicharts/doji`, o en `dojicharts/dojicharts.github.io` si es de la web, con qué hay que hacer, por qué y «Hecha cuando». Aquí solo se enlaza.
- Las fases van en orden, y dentro de cada fase las incidencias van en el orden de su lista. Los títulos no llevan número.
- Etiquetas: una por fase (`fase-0`, `fase-3`, `fase-4`, `fase-5`) o por apartado (`fallos`, `sincronizacion`, `settings`, `entrar-con-google`); `decide-el-dueño` si necesita al dueño (aprobar, comprar, probar en sus dispositivos); `bloqueada` si espera a otra incidencia, con el motivo en la descripción; `en-curso` si alguien la está haciendo, con la rama en la descripción; `en-fila` si va en una fila que el sistema lanza sola, en orden, en cuanto se desbloquea. Cada fase tiene su hito.
- La PR que hace una tarea cierra su incidencia («Closes #N»). Al cerrarse una incidencia, se quita `bloqueada` a las que solo esperaban por ella.
- Una tarea nueva: se abre su incidencia, con su etiqueta y su hito, y se añade aquí en su sitio.
- Cuando se cierra una fase entera, se borra su sección y se apunta en el historial de abajo.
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

1. [#44](https://github.com/dojicharts/doji/issues/44) Verificar la marca en Google si lo pide
2. Probar con Google de verdad lo que solo se probó con uno falso:
   - [#45](https://github.com/dojicharts/doji/issues/45) Probar con Google de verdad: un cambio sin conexión se sube al reconectar
   - [#47](https://github.com/dojicharts/doji/issues/47) Probar con Google de verdad: que el md5Checksum coincida
   - [#48](https://github.com/dojicharts/doji/issues/48) Probar con Google de verdad: ordenador dormido, sin Wi-Fi, npm run dev y más de 5 MB

Las cuatro esperan al dueño (`decide-el-dueño`).

**Hecha cuando:** cualquiera que descargue doji puede entrar con su cuenta de Google y ver sus datos en dos ordenadores.

## Fase 4: apps de escritorio (Mac, Windows y Linux)

Objetivo: descargar, doble clic y listo, sin Node ni terminal.

1. [dojicharts.github.io#4](https://github.com/dojicharts/dojicharts.github.io/issues/4) Explicar con capturas cómo abrir doji la primera vez en Mac y Windows (Mac ya está, en dojicharts.github.io#14; falta Windows)
2. [#61](https://github.com/dojicharts/doji/issues/61) Probar la app en Mac, Windows y Linux de verdad (espera al dueño, `decide-el-dueño`: son sus máquinas)

**Hecha cuando:** alguien que no programa descarga doji desde la web en Mac, Windows o Linux, lo abre, ve gráficos, le llegan alertas con la ventana cerrada y se actualiza solo.

---

## Riesgos que hay que tener presentes

| Riesgo | Qué pasaría | Cómo se reduce |
|---|---|---|
| Yahoo cambia o corta su acceso | Falla para todos a la vez | Respaldo con claves gratuitas, aviso dentro de la app, arreglo rápido con actualizaciones automáticas y `npm run release` (hechos en las fases 4 y 5) |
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
- **28–29/11/2026, fase 0 casi entera (PR #25):** proyecto de Google Cloud `doji-516116` (Drive API, permiso `drive.file` y cliente de escritorio); portada y privacidad públicas; organización `dojicharts`, repo movido a `dojicharts/doji`, web en `https://dojicharts.github.io` y rama `gh-pages` vieja borrada; primer inicio de sesión real, con la vuelta a `/oauth/google`; «Información de la marca» rellenada y app «En producción» (mientras siga en «Prueba», la sesión caduca a los 7 días y solo entran los usuarios de prueba); prueba con tres ordenadores contra Google de verdad (el nuevo trae la de Drive sin preguntar, los cambios llegan en segundos en los dos sentidos y con dos copias distintas pregunta y guarda la otra en `state.json.bak-…`); ID y secreto del cliente en `server/googleClient.ts`, con el aviso de «secreto detectado» de GitHub permitido como falso positivo porque Google no trata como secreto el de una app de escritorio.
- **29/11/2026, fase 1 cerrada (PR #26):** Node 26 en `package.json` (`engines`), `.nvmrc`, el CI, el README y la guía; `@types/node` 22 → 26 y `jsdom` 29 → 31; `@types/react`, `styled-components`, `vite` y `vitest` a la última; `tsx` se queda, porque Node 26 exige la extensión en los imports relativos (faltaba en 140, en 39 archivos) y el MCP que la gente tiene registrado usa `node_modules/.bin/tsx`; tests, build y smoke en verde con Node 26; Dependabot semanal, agrupado en una PR.
- **29/11/2026, fase 2 cerrada (PRs 1 y 2 de `dojicharts.github.io`):** la web se publica con GitHub Actions (hizo falta `gh auth refresh -h github.com -u giansegura -s workflow`; «Deploy from a branch» compila con Jekyll, lección de cornercase-gpui, y con Actions deja de hacer falta el `.nojekyll`; `/` y `/privacidad` no pueden cambiar porque Google las tiene apuntadas), en inglés y español, con diseño propio, botón de descarga que detecta el sistema y lleva a las instrucciones del repo hasta que haya apps, capturas reales con `npm run shot` en claro y oscuro, la guía (`docs/guia.md`) y «Primeros pasos» como páginas, los avisos legales, y título, descripción, imagen para compartir e icono.
- **29/11/2026:** decidido el método: este archivo es el plan y cada tarea pendiente es una incidencia de GitHub, con una etiqueta y un hito por fase.
- **29/11/2026, tres fallos conocidos y una prueba hechos:** PR #29 ([#30](https://github.com/dojicharts/doji/issues/30), [#31](https://github.com/dojicharts/doji/issues/31) y [#32](https://github.com/dojicharts/doji/issues/32)): la app ya no se queda en blanco al reconstruir el gráfico, con dos pestañas visibles ninguna se bloquea (cada pestaña usa una sola conexión) y el último cambio no se pierde al cerrar la pestaña con más de unos 60 KB de configuración (las notas viajan por símbolo); y el dueño probó con Google de verdad cerrar sesión y volver a entrar ([#46](https://github.com/dojicharts/doji/issues/46)).
- **30/11/2026, fase 3 cerrada (PRs #77, #91, #96, #100 y #102):** la prueba de Tauri confirmó que la app de escritorio recibe los datos de Yahoo sin servidor (las alertas con la ventana cerrada irán en Rust); la lógica está en `packages/core`, sin Node y detrás de puertos; la interfaz en `packages/ui`, hablando por un cliente; lo común en `packages/shared`; el servidor en `apps/server` y el MCP en `apps/mcp`, con npm workspaces y los comandos de siempre desde la raíz. `mcp/index.ts` sigue para quien ya lo registró, y `apps/native` llega con #54.
- **2–3/12/2026, fallos, sincronización, entrar con Google y app de escritorio (PRs #108–#112, #115–#119 y dojicharts.github.io#13):** cada alerta llega una sola vez a Telegram con dos ordenadores y solo salta cuando el precio la cruza de verdad ([#33](https://github.com/dojicharts/doji/issues/33), [#93](https://github.com/dojicharts/doji/issues/93)); restaurar una versión antigua de Drive deja esa versión en todos los ordenadores y una nota borrada ya no vuelve sin preguntar ([#87](https://github.com/dojicharts/doji/issues/87), [#88](https://github.com/dojicharts/doji/issues/88)); «Cerrar sesión» solo cierra este ordenador, «Retirar el permiso» es un botón aparte y la política de privacidad lo dice ([#37](https://github.com/dojicharts/doji/issues/37), [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)); se sincronizan copias de más de 5 MB ([#40](https://github.com/dojicharts/doji/issues/40)); «Sign in» y el estado de Drive en la barra de arriba ([#64](https://github.com/dojicharts/doji/issues/64)); y la app de escritorio de Tauri en `apps/native`, con la interfaz y core dentro y sin Node ([#54](https://github.com/dojicharts/doji/issues/54)). Sin probar aún en la app: Cmd+Q, cerrar con el botón rojo, enlaces externos y copiar y pegar, ni Windows y Linux (quedan para [#61](https://github.com/dojicharts/doji/issues/61)).
- **3–6/12/2026, fase 4 casi entera, fase 5 cerrada e interfaz renovada (PRs #124–#138 y #147–#157, y dojicharts.github.io#14–#16, #19 y #21):** la app de escritorio sigue vigilando las alertas con la ventana cerrada, desde la barra de menú o la bandeja, con la vigilancia en Rust, y puede abrirse al iniciar el ordenador ([#55](https://github.com/dojicharts/doji/issues/55)); se entra con Google desde la app, en el navegador del sistema ([#56](https://github.com/dojicharts/doji/issues/56)); tu IA se conecta a la app instalada por MCP (`--mcp` y «Settings › Connect your AI»), y la guía lo explica ([#57](https://github.com/dojicharts/doji/issues/57), [dojicharts.github.io#5](https://github.com/dojicharts/dojicharts.github.io/issues/5)); instaladores en GitHub Releases para Mac (un `.dmg` universal), Windows (`.exe`) y Linux (`.AppImage`, `.deb` y `.rpm`) ([#58](https://github.com/dojicharts/doji/issues/58), [#121](https://github.com/dojicharts/doji/issues/121), [#122](https://github.com/dojicharts/doji/issues/122)); actualizaciones automáticas firmadas con las claves gratuitas del actualizador de Tauri ([#59](https://github.com/dojicharts/doji/issues/59)); «Import settings…» enseña qué trae el `state.json` del doji del repo antes de pasarlo a la app ([#60](https://github.com/dojicharts/doji/issues/60)); exportar ajustes, CSV y capturas abre el diálogo de guardar del sistema ([#129](https://github.com/dojicharts/doji/issues/129)); la interfaz, en inglés y español, con la del sistema por defecto ([#62](https://github.com/dojicharts/doji/issues/62)); y en la web, el botón de descarga lleva a la última versión ([dojicharts.github.io#6](https://github.com/dojicharts/dojicharts.github.io/issues/6)) y «Primeros pasos» explica con capturas cómo abrir doji la primera vez en Mac (falta Windows, [dojicharts.github.io#4](https://github.com/dojicharts/dojicharts.github.io/issues/4)). Fase 5 cerrada: subir la versión de `package.json` en `main` publica sola la etiqueta, los instaladores y la actualización, y `npm run release` abre la PR de la versión ([#68](https://github.com/dojicharts/doji/issues/68)); la barra de arriba avisa cuando Yahoo deja de responder a todos ([#69](https://github.com/dojicharts/doji/issues/69)). Publicadas las versiones 0.2.0 (4/12, PR #134), 0.3.0 (5/12, PR #136) y 0.4.0 (6/12, PR #157). Interfaz renovada, en fila (5–6/12): fuera la cinta de mercados ([#139](https://github.com/dojicharts/doji/issues/139)); la esquina de «más herramientas» de la barra izquierda, solo al pasar el ratón ([#143](https://github.com/dojicharts/doji/issues/143)); el menú «Chart» con controles segmentados y una base común de diseño para los menús ([#144](https://github.com/dojicharts/doji/issues/144)); el filtro de la lista, un icono en su cabecera ([#142](https://github.com/dojicharts/doji/issues/142)); los paneles bajo la lista, una barra de pestañas ([#141](https://github.com/dojicharts/doji/issues/141)); siete temas más, diez en total ([#140](https://github.com/dojicharts/doji/issues/140)); Settings, un diálogo con secciones ([#145](https://github.com/dojicharts/doji/issues/145)); «Indicators», un panel con buscador y una leyenda interactiva en el gráfico ([#146](https://github.com/dojicharts/doji/issues/146)); y la guía, sin la cinta y con los diez temas ([dojicharts.github.io#17](https://github.com/dojicharts/dojicharts.github.io/issues/17), [dojicharts.github.io#18](https://github.com/dojicharts/dojicharts.github.io/issues/18)). Además, las capturas y el smoke usan un Chrome aparte, nunca el del usuario (PR #147). Lo que esas PRs no pudieron probar en Mac, Windows y Linux de verdad (bandeja y barra de menú, notificaciones, el actualizador entre dos versiones publicadas, el MCP en Windows y Linux) queda para [#61](https://github.com/dojicharts/doji/issues/61).
