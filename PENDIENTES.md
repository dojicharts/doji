# Pendientes de doji

El plan de trabajo de doji: el objetivo, las decisiones tomadas y el orden de las tareas. Cada tarea es una incidencia de GitHub.

**Cómo se usa este archivo**

- Cada tarea pendiente es una incidencia de GitHub en `dojicharts/doji`, o en `dojicharts/dojicharts.github.io` si es de la web, con qué hay que hacer, por qué y «Hecha cuando». Aquí solo se enlaza.
- Las fases van en orden, y dentro de cada fase las incidencias van en el orden de su lista. Los títulos no llevan número.
- Etiquetas: una por fase (`fase-0`, `fase-3`, `fase-4`, `fase-5`) o por apartado (`fallos`, `sincronizacion`, `settings`, `entrar-con-google`); `decide-el-dueño` si necesita al dueño (aprobar, comprar, probar en sus dispositivos); `bloqueada` si espera a otra incidencia, con el motivo en la descripción; `en-curso` si alguien la está haciendo, con la rama en la descripción. Cada fase tiene su hito.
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

**Hecha cuando:** cualquiera que descargue doji puede entrar con su cuenta de Google y ver sus datos en dos ordenadores.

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

1. [#49](https://github.com/dojicharts/doji/issues/49) Prueba previa de Tauri: Yahoo responde a la app sin servidor
2. [#50](https://github.com/dojicharts/doji/issues/50) Sacar la lógica a packages/core detrás de puertos
3. [#51](https://github.com/dojicharts/doji/issues/51) Un cliente de doji para que la interfaz no sepa con quién habla
4. [#52](https://github.com/dojicharts/doji/issues/52) Carpeta de datos de cada sistema en las apps
5. [#53](https://github.com/dojicharts/doji/issues/53) Mover el código a packages/ y apps/ sin cambiar lo que hace

**Hecha cuando:** `npm start` funciona como siempre, `packages/core` no importa nada de Node y la prueba de Tauri pinta datos de Yahoo.

## Fase 4: apps de escritorio (Mac, Windows y Linux)

Objetivo: descargar, doble clic y listo, sin Node ni terminal.

1. [#54](https://github.com/dojicharts/doji/issues/54) App de Tauri en apps/native
2. [#55](https://github.com/dojicharts/doji/issues/55) Alertas con la ventana cerrada
3. [#56](https://github.com/dojicharts/doji/issues/56) Entrar con Google desde la app
4. [#57](https://github.com/dojicharts/doji/issues/57) Conectar tu IA (MCP) a la app instalada
5. [dojicharts.github.io#5](https://github.com/dojicharts/dojicharts.github.io/issues/5) Explicar en la guía cómo conectar tu IA a la app instalada
6. [#58](https://github.com/dojicharts/doji/issues/58) Instaladores para Mac, Windows y Linux en GitHub Releases
7. [#59](https://github.com/dojicharts/doji/issues/59) Actualizaciones automáticas firmadas
8. [dojicharts.github.io#4](https://github.com/dojicharts/dojicharts.github.io/issues/4) Explicar con capturas cómo abrir doji la primera vez en Mac y Windows
9. [#60](https://github.com/dojicharts/doji/issues/60) Pasar los datos del doji del repo a la app
10. [#61](https://github.com/dojicharts/doji/issues/61) Probar la app en Mac, Windows y Linux de verdad
11. [dojicharts.github.io#6](https://github.com/dojicharts/dojicharts.github.io/issues/6) Enlazar la descarga a la última versión de cada sistema
12. [#62](https://github.com/dojicharts/doji/issues/62) Interfaz en inglés y español

**Hecha cuando:** alguien que no programa descarga doji desde la web en Mac, Windows o Linux, lo abre, ve gráficos, le llegan alertas con la ventana cerrada y se actualiza solo.

## Fase 5: mantenerlo vivo

1. [#67](https://github.com/dojicharts/doji/issues/67) Versiones 1.2.3 y un CHANGELOG.md
2. [#68](https://github.com/dojicharts/doji/issues/68) Publicar una versión con una sola acción
3. [#69](https://github.com/dojicharts/doji/issues/69) Avisar dentro de la app cuando Yahoo falla para todos
4. [#70](https://github.com/dojicharts/doji/issues/70) Más fuentes de respaldo con clave gratuita
5. [#71](https://github.com/dojicharts/doji/issues/71) Plantillas de incidencias y guía para colaborar

---

## Fallos conocidos

1. [#33](https://github.com/dojicharts/doji/issues/33) Cada alerta llega dos veces a Telegram con dos ordenadores en marcha
2. [#73](https://github.com/dojicharts/doji/issues/73) La prueba smoke falla a veces en el paso 39 por un píxel
3. [#74](https://github.com/dojicharts/doji/issues/74) La leyenda de RSI o MACD se queda atrás al arrastrar el separador
4. [#75](https://github.com/dojicharts/doji/issues/75) Una ráfaga de alertas puede hacer que una pestaña envíe guardados que nadie pidió
5. [dojicharts.github.io#7](https://github.com/dojicharts/dojicharts.github.io/issues/7) Guía: corregir la frase sobre pestañas abiertas
## Mejoras de la sincronización con Drive

La primera va antes que las demás: la PR #25 se mergeó sabiéndolo (decidido el 29/11/2026).

1. [#34](https://github.com/dojicharts/doji/issues/34) Un ordenador nuevo puede sustituir sin preguntar la configuración de otro
2. [#35](https://github.com/dojicharts/doji/issues/35) Mezclar los cambios campo a campo al sincronizar
3. [#36](https://github.com/dojicharts/doji/issues/36) Avisar cuando los dispositivos tienen versiones de doji distintas
4. [#37](https://github.com/dojicharts/doji/issues/37) «Cerrar sesión» solo en este ordenador y «Retirar el permiso» aparte
5. [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3) Política de privacidad: «Sign out» ya no retira el permiso
6. [#38](https://github.com/dojicharts/doji/issues/38) Guardar en disco el aviso de «tu configuración se sustituyó»
7. [#39](https://github.com/dojicharts/doji/issues/39) Validar un state.json editado a mano antes de subirlo
8. [#40](https://github.com/dojicharts/doji/issues/40) Sincronizar copias de más de 5 MB

## Panel de Settings

1. [#41](https://github.com/dojicharts/doji/issues/41) «Syncing…» parpadea cada minuto en Settings
2. [#42](https://github.com/dojicharts/doji/issues/42) «Offline» no desaparece hasta reabrir Settings
3. [#43](https://github.com/dojicharts/doji/issues/43) Las acciones de Google en Settings pierden el foco del teclado

## Entrar con Google

Cada una se dibuja y la aprueba el dueño antes de construirla.

1. [#63](https://github.com/dojicharts/doji/issues/63) Diseñar «Sign in» en la pantalla principal
2. [#64](https://github.com/dojicharts/doji/issues/64) Construir «Sign in» en la pantalla principal
3. [#65](https://github.com/dojicharts/doji/issues/65) Diseñar la página de vuelta de Google
4. [#66](https://github.com/dojicharts/doji/issues/66) Construir la página de vuelta de Google

---

## Riesgos que hay que tener presentes

| Riesgo | Qué pasaría | Cómo se reduce |
|---|---|---|
| Yahoo cambia o corta su acceso | Falla para todos a la vez | Respaldo con claves gratuitas, aviso dentro de la app, arreglo rápido con actualizaciones automáticas (fases 4 y 5) |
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
