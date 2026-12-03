# Entrar con Google, a la vista y de vuelta

Boceto para aprobar **antes de construir nada**. Es solo diseño: no cambia ningún archivo de la aplicación. Responde a [#63](https://github.com/dojicharts/doji/issues/63) (el «Sign in» a la vista) y [#65](https://github.com/dojicharts/doji/issues/65) (la página de vuelta de Google), cuyo «Hecha cuando» es que el dueño apruebe el boceto. Construirlo es [#64](https://github.com/dojicharts/doji/issues/64) (la barra y el menú) y [#66](https://github.com/dojicharts/doji/issues/66) (la página de vuelta). Las decisiones del final también tocan [#37](https://github.com/dojicharts/doji/issues/37) y [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3) (la política de privacidad de la web).

Los bocetos son páginas HTML/CSS sueltas en [`entrar-con-google/`](entrar-con-google/) (se abren con el navegador, sin servidor ni red) y sus capturas PNG, en la carpeta [`capturas/`](entrar-con-google/capturas/). Las pantallas dibujadas están en inglés, como la interfaz de doji; las notas, en español.

| Boceto | Qué enseña |
|---|---|
| [`barra-a.html`](entrar-con-google/barra-a.html) | Opción A: la cuenta al final de la barra (la recomendada), en sus siete estados |
| [`barra-b.html`](entrar-con-google/barra-b.html) | Opción B: una nube de sincronización junto a los iconos de la derecha |
| [`barra-c.html`](entrar-con-google/barra-c.html) | Opción C: dentro del logo de doji |
| [`cuenta.html`](entrar-con-google/cuenta.html) | El menú de la cuenta (opción A): todos los estados y las ventanas |
| [`vuelta.html`](entrar-con-google/vuelta.html) | La página a la que vuelve Google: éxito, permiso denegado, enlace caducado, sin conexión y «Google no terminó» (cinco resultados) |
| [`doji.css`](entrar-con-google/doji.css) | Colores y medidas compartidos, copiados de `packages/ui/theme/tokens.ts` y de los estilos de la barra |

## Qué se pide

Tres apartados de [`PENDIENTES.md`](../../PENDIENTES.md) tocan este diseño. Cada tarea es una incidencia de GitHub y el resumen de abajo sale de sus títulos y descripciones:

- **[Entrar con Google](../../PENDIENTES.md#entrar-con-google)** ([#63](https://github.com/dojicharts/doji/issues/63), [#65](https://github.com/dojicharts/doji/issues/65), [#64](https://github.com/dojicharts/doji/issues/64), [#66](https://github.com/dojicharts/doji/issues/66)): poner «Sign in» en la pantalla principal (sin sesión, «Sign in»; con sesión, la cuenta y el estado de la sincronización), siempre opcional y sin molestar a quien no lo use; y rediseñar la página de vuelta de Google (logo, claro y oscuro, móvil, un botón claro para volver, los fallos de permiso denegado, enlace caducado y sin conexión, que vuelva sola a doji si puede y que el código de Google no se quede en la dirección). Los dos idiomas llegan con [#62](https://github.com/dojicharts/doji/issues/62).
- **[Mejoras de la sincronización con Drive](../../PENDIENTES.md#mejoras-de-la-sincronización-con-drive)** ([#34](https://github.com/dojicharts/doji/issues/34), [#36](https://github.com/dojicharts/doji/issues/36), [#37](https://github.com/dojicharts/doji/issues/37), [#38](https://github.com/dojicharts/doji/issues/38), [#40](https://github.com/dojicharts/doji/issues/40) y [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)): «Cerrar sesión» solo en este ordenador y «Retirar el permiso» como botón aparte ([#37](https://github.com/dojicharts/doji/issues/37)), que el aviso de «tu configuración se sustituyó» se guarde en disco ([#38](https://github.com/dojicharts/doji/issues/38)), avisar de versiones de doji distintas ([#36](https://github.com/dojicharts/doji/issues/36)), copias de más de 5 MB ([#40](https://github.com/dojicharts/doji/issues/40)), y que «elegir copia» salga más a menudo cuando se arregle [#34](https://github.com/dojicharts/doji/issues/34).
- **[Panel de Settings](../../PENDIENTES.md#panel-de-settings)** ([#41](https://github.com/dojicharts/doji/issues/41), [#42](https://github.com/dojicharts/doji/issues/42), [#43](https://github.com/dojicharts/doji/issues/43)): que «Syncing…» no parpadee cada minuto, que «Offline» se quite solo y que las acciones de Google no pierdan el foco del teclado.

Entrar con Google desde la aplicación de escritorio es [#56](https://github.com/dojicharts/doji/issues/56) (fase 4) y queda fuera de este diseño.

Este documento describe comportamiento, no líneas de código: [#34](https://github.com/dojicharts/doji/issues/34)–[#43](https://github.com/dojicharts/doji/issues/43) están en curso (rama `sync-mejoras`).

## Cómo está hoy

Capturas hechas con doji con datos de demostración (sin precios, sin logos y sin Google: ver «Cómo se hicieron las capturas»).

| Escritorio, oscuro | Escritorio, claro |
|---|---|
| ![Barra de hoy, escritorio, tema oscuro](entrar-con-google/capturas/hoy-escritorio-oscuro.png) | ![Barra de hoy, escritorio, tema claro](entrar-con-google/capturas/hoy-escritorio-claro.png) |

- **Solo se entra desde Settings.** El bloque «Google Drive» es lo último de un menú largo (Telegram, copia de datos…). Es el problema que nombra [#63](https://github.com/dojicharts/doji/issues/63): nadie lo busca ahí.

  | Sin sesión | Con sesión |
  |---|---|
  | ![Settings sin sesión](entrar-con-google/capturas/hoy-settings-sin-sesion.png) | ![Settings con sesión](entrar-con-google/capturas/hoy-settings-con-sesion.png) |

- **Con sesión solo hay texto** («Signed in as …», «Last synced …», «Sync now», «Sign out»), y el estado solo se ve con el menú abierto.
- **El aviso de «settings replaced»** hoy es un texto rojo en la barra, igual que un error.
- **La barra no se adapta al ancho.** La barra no tiene reglas de ancho (la lista de valores sí usa reglas de contenedor, la barra no): no se parte, sus botones se encogen hasta su mínimo y lo que no cabe queda cortado. Medida en la captura: la barra necesita **656 px**; a 390 px se ven el logo, el símbolo, D/W/M, el botón de dos gráficos, «Indicators», «Chart» y un trozo de «Settings». **Los iconos de la derecha (Replay, alertas, calendario, cámara, tema y lista) no se ven.** Es el estado de partida: cualquier control nuevo que viva en la parte derecha de la barra desaparecería igual, así que cada opción de abajo dice cómo se queda a la vista.

  ![Barra de hoy a 390 px](entrar-con-google/capturas/hoy-estrecho-oscuro.png)

- **La página de vuelta de Google** es una línea de texto y un enlace sobre blanco, en cualquier tema:

  | Permiso denegado | Enlace caducado |
  |---|---|
  | ![Vuelta de hoy, cancelado](entrar-con-google/capturas/hoy-vuelta-cancelado.png) | ![Vuelta de hoy, caducado](entrar-con-google/capturas/hoy-vuelta-caducado.png) |

  La página de éxito («doji is now signed in to Google Drive. You can close this tab and go back to doji.») no se pudo capturar sin entrar de verdad en una cuenta de Google; tiene la misma forma que estas.
- **Un fallo real**: la dirección con `code` y `state` se queda en la pestaña y el servidor no recuerda el resultado. Como el intento de entrada se gasta al volver (a propósito: solo una vuelta puede terminarlo), recargar esa dirección después de un éxito muestra «This sign-in link is no longer valid», aunque se haya entrado bien. El diseño de abajo lo arregla con un `303` a una dirección limpia que repite el resultado, sin cambiar el orden en que el servidor gasta el intento (se arregla al construir [#66](https://github.com/dojicharts/doji/issues/66)).

## Entrar, a la vista: tres opciones

Cada opción se dibujó en siete estados (sin sesión, entrando, sincronizado, sincronizando, sin conexión, error y «settings replaced»), a 1440 px y a 390 px, en claro y oscuro. Las capturas están en `capturas/barra-{a,b,c}-{escritorio,estrecho}-{oscuro,claro}.png`; aquí, la de escritorio oscuro y los enlaces a las otras tres.

### A. La cuenta al final de la barra (recomendada)

![Opción A, escritorio oscuro](entrar-con-google/capturas/barra-a-escritorio-oscuro.png)

[Escritorio claro](entrar-con-google/capturas/barra-a-escritorio-claro.png) · [Estrecho oscuro](entrar-con-google/capturas/barra-a-estrecho-oscuro.png) · [Estrecho claro](entrar-con-google/capturas/barra-a-estrecho-claro.png)

- **Dónde:** tras el botón de la lista, separado por una raya.
- **Sin sesión:** un botón discreto, en gris, con una nube y «Sign in». En ancho estrecho, solo la nube.
- **Entrando:** «Signing in…» con un anillo fijo.
- **Con sesión:** un círculo de 22 px con la inicial del correo (Google solo nos da el correo: no hay nombre ni foto) y una marca de 8 px en la esquina. **Cada estado tiene su color y su forma**, para que no dependa solo del color: círculo verde lleno (sincronizado), anillo en acento (sincronizando), círculo hueco gris (sin conexión), rombo rojo (error) y cuadrado dorado («settings replaced»).
- **Palabras:** solo en los problemas, y solo en ancho: «Drive offline», «Drive not syncing», «Settings replaced by Drive» (y «Drive sign-in expired» si caducó). **Nombran Drive** porque la palabra queda lejos del círculo y, sola, «Offline» junto a Replay se leería como que doji o sus precios están sin conexión. Lo sano no dice nada. La palabra se escribe en el color del texto (el color queda en la marca: el dorado y el rojo sobre blanco no llegan a 4,5:1 como texto) y **va a la izquierda de los iconos de la derecha, no dentro del control**, para que Replay, alertas, calendario, cámara, tema y lista no se muevan cuando el estado cambia con la sesión iniciada (si no, al volver de «Drive offline» a sincronizado todos los iconos saltarían y invitarían a pulsar el equivocado). **Pulsar la palabra abre el mismo menú de la cuenta** (es un blanco más grande que el círculo; para el teclado y los lectores de pantalla sigue siendo solo el círculo, que lleva la etiqueta). Al entrar o salir de la cuenta los iconos sí se desplazan, porque «Sign in» es más ancho que el círculo: se acepta, no hay nadie pulsando a mitad de la transición.
- **Convive con los avisos de la barra.** Ese hueco es el del texto rojo de hoy, que sigue llevando otros avisos de doji (por ejemplo, que no se cargó el tipo de cambio del euro). Si hay un aviso y una palabra de estado a la vez, van por este orden de izquierda a derecha: el aviso y, a su derecha, la palabra de Drive (fila 8 de `barra-a.html`). Si no caben, **el aviso cede con puntos suspensivos** y la palabra de Drive y los iconos conservan su sitio. Los avisos de Google (el reemplazo de ajustes) dejan de pasar por el hueco rojo: los lleva la marca dorada.
- **Ancho estrecho:** el control se queda fijo a la derecha y es el medio de la barra el que cede (se recorta). Las palabras de estado se ocultan: lo dicen la forma y el color de la marca, y la etiqueta para lectores de pantalla. El control se ve siempre; los demás iconos de la derecha siguen sin verse, como hoy. Los bocetos simplifican el recorte (los botones no se encogen, se cortan) y hacer responsive el resto de la barra queda fuera de este diseño.
- **A favor:** se ve sin buscar, es personal (la inicial dice «tu cuenta»), cuesta poco ancho (30 px) y no molesta: sin sesión es una palabra gris al final.
- **En contra:** añade un elemento más a una barra que ya se corta; sin sesión hay una palabra más en la pantalla de quien nunca la usará (por eso se propone «Hide from the bar»); y **en estrecho, sin sesión, A es una nube gris suelta**, que es la misma objeción que se le pone a B (una nube gris no dice «inicia sesión»). Con sesión, A gana en cualquier ancho, porque la inicial dice «tu cuenta».

### B. Una nube de sincronización con los iconos de la derecha

![Opción B, escritorio oscuro](entrar-con-google/capturas/barra-b-escritorio-oscuro.png)

[Escritorio claro](entrar-con-google/capturas/barra-b-escritorio-claro.png) · [Estrecho oscuro](entrar-con-google/capturas/barra-b-estrecho-oscuro.png) · [Estrecho claro](entrar-con-google/capturas/barra-b-estrecho-claro.png)

- **Dónde:** un botón más de la fila de iconos, junto a Replay. El dibujo de la nube lleva el estado: vacía, con tres puntos, con marca, con flechas, tachada, con «!» y con una flecha hacia atrás para «replaced». No hay avatar; el correo solo se ve en el menú.
- **Ancho estrecho:** igual que A, hay que fijarlo; en el boceto pasa al final de la barra. Si no, se corta con los demás iconos.
- **A favor:** lo más compacto y lo más coherente con la fila de iconos.
- **En contra:** una nube gris entre seis iconos no dice «inicia sesión» a quien no sabe de qué va; ocho significados con un solo icono de 18 px se leen mal (la nube con flechas y la de «!» son difíciles de distinguir de un vistazo); y no tiene sitio para una palabra.

### C. Dentro del logo de doji

![Opción C, escritorio oscuro](entrar-con-google/capturas/barra-c-escritorio-oscuro.png)

[Escritorio claro](entrar-con-google/capturas/barra-c-escritorio-claro.png) · [Estrecho oscuro](entrar-con-google/capturas/barra-c-estrecho-oscuro.png) · [Estrecho claro](entrar-con-google/capturas/barra-c-estrecho-claro.png)

- **Dónde:** el logo pasa a ser un menú de la aplicación con la cuenta, «Settings» y «Keyboard shortcuts». El estado es una marca en la esquina del logo, con las mismas formas que en A (círculo lleno, anillo, círculo hueco, rombo, cuadrado). Sin sesión (y mientras se entra) la barra no cambia.
- **Ancho estrecho:** es lo primero de la barra, así que siempre se ve y no hace falta fijar nada.
- **A favor:** lo más discreto; no molesta a nadie.
- **En contra:** apenas se encuentra mejor que hoy «Settings»: nadie espera una cuenta tras el logo, y «entrando» no tiene dónde mostrarse. Es justo el problema que pide resolver [#63](https://github.com/dojicharts/doji/issues/63). Además cambia lo que hace pulsar el logo, que hoy no hace nada.

### Recomendación: A

A es la única que cumple a la vez los tres requisitos de [#63](https://github.com/dojicharts/doji/issues/63) en pantalla ancha: **se ve** (B y C esconden la entrada en un icono o en el logo; en estrecho y sin sesión A también se reduce a una nube, y ahí solo empata con B), **sigue siendo opcional** (sin sesión es una palabra gris, y se puede ocultar) y **no depende del ancho** (se fija a la derecha). B es la alternativa si el dueño prefiere cero palabras en la barra; C, si prefiere cero cambios visibles.

## El menú de la cuenta

Boceto: [`cuenta.html`](entrar-con-google/cuenta.html). Se abre al pulsar el control de A, con el aspecto de los menús de hoy; en ancho estrecho es una hoja a 8 px de los dos bordes, bajo la barra.

![El menú de la cuenta, escritorio oscuro](entrar-con-google/capturas/cuenta-escritorio-oscuro.png)

[Escritorio claro](entrar-con-google/capturas/cuenta-escritorio-claro.png) · [Estrecho oscuro](entrar-con-google/capturas/cuenta-estrecho-oscuro.png) · [Estrecho claro](entrar-con-google/capturas/cuenta-estrecho-claro.png)

Los textos reutilizan los del bloque «Google Drive» de Settings de hoy; lo nuevo son los botones «Hide from the bar», «Show in the bar», «Cancel», «Continue on Google», «Try now», «OK», «Sign out of this computer» y «Revoke access…».

- **Sin sesión:** «Keep your settings in your own Google Drive and use them on any computer. doji only sees the files it creates.», un botón principal «Sign in with Google» y «Hide from the bar».
- **Entrando, flujo (i), recomendado.** Con el flujo de la misma pestaña, doji se fue a Google; este estado solo se ve si el usuario vuelve con «Atrás» o abre otra pestaña de doji sin terminar, porque el intento dura 10 minutos. La barra se queda como «sin sesión» (no hay anillo que moleste hasta 10 minutos) y es el menú el que avisa: «You didn't finish signing in.», un botón «Continue on Google» (sigue en esta pestaña) y «Cancel», que olvida el intento.
- **Entrando, flujo (ii), pestaña nueva:** «Finish signing in on the Google page.», «Open the Google page» (que existe por los bloqueadores de ventanas) y «Cancel»; la barra enseña el anillo y «Signing in…».
- **Sincronizado:** el correo, «Synced · 2 min ago», «Sync now», una raya, «Sign out of this computer» y, más pequeño y en rojo, «Revoke access…».
- **Sincronizando:** «Syncing…», con «Sync now» en `aria-disabled`.
- **Sin conexión:** «Offline. Your changes stay on this computer and doji will try again.» y «Try now». «Revoke access…» queda desactivado: necesita red.
- **Error:** «Google Drive is not answering. doji will try again.» y «Try now». Variante de más de 5 MB: «Your settings are over 5 MB, the most Google Drive copies can hold.», sin «Try now», que no lo arreglaría.
- **«Settings replaced»:** «Your settings were replaced by the copy in Google Drive at 14:32. Your previous copy is kept as a backup.» y «OK». La marca dorada dura hasta que el usuario lo ve, no hasta que pasa un tiempo: **se acaba al pulsar «OK» o al cerrar el menú después de haberlo mostrado** (abrirlo no basta, para que un redibujado no lo borre sin leerlo). Sustituye al texto rojo de la barra de hoy.
- **«Settings replaced», sin guardar el último cambio.** Hoy el aviso tiene dos textos: el de arriba y «Replaced by Google Drive. Last change not saved.», para cuando un guardado local se rechazó al reemplazar. El diseño conserva las dos variantes: la segunda dice «Your settings were replaced by the copy in Google Drive at 14:32. Your last change could not be saved.» y **no** habla de copia de seguridad, porque ese cambio no se escribió en ninguna parte.
- **Caducada:** «Your Google sign-in expired. Sign in again to keep syncing.», con «Sign in with Google» y «Sign out of this computer». La marca es un rombo rojo y, en ancho, la palabra «Drive sign-in expired».
- **Elegir copia:** una **ventana** con las dos copias resumidas (listas, símbolos, dibujos y fecha) y tres botones: «Keep this computer's» y «Use Google Drive's», **con el mismo peso** (ninguno es el principal: no hay razón para empujar a reemplazar los ajustes de este ordenador), y «Sign out of this computer», que hace solo eso (el «Sign out» de hoy retira el permiso en todos los ordenadores, que es justo la ambigüedad que se quita). Es ventana y no menú para que no se cierre por accidente, porque elegir mal pierde cambios (queda una copia de seguridad) y porque saldrá más a menudo cuando se arregle [#34](https://github.com/dojicharts/doji/issues/34).
- **Retirar el permiso:** una ventana de confirmación: «Remove doji's access to your Google Drive? Every computer you use doji on stops syncing and has to sign in again. Your file stays in your Drive.», con «Revoke access» (el peligroso) y «Cancel».
- **Aviso al instante (opcional):** si doji está abierto cuando se sustituyen los ajustes, un aviso con el aspecto de los de alertas. El gráfico cambia delante del usuario y conviene explicarlo. No sustituye a la marca dorada, que sigue hasta que se vea. Usa los mismos dos textos que el menú (con y sin «Last change not saved»; en la segunda no promete copia de seguridad) y **su «OK» cuenta como haberlo visto: apaga también la marca dorada**.
- **Éxito, dentro de doji.** Con el flujo (i) un éxito nunca enseña la tarjeta de vuelta: el `303` abre doji en `/`. Se avisa con un aviso del estilo de las alertas («Signed in as ana@example.com. doji will keep your settings in your Drive.») y el control pasa a «synced». Se dibuja en `cuenta.html` (pieza 13).
- **Último resultado, tras un fallo.** Con el flujo (i), al volver con «Back to doji», el menú muestra el último resultado encima de «Sign in with Google» («Sign-in cancelled. You didn't give doji access to Google Drive.»). Solo se guarda el resultado de una vuelta que traiga el `state` pendiente (éxito, denegado, sin conexión, Google no terminó). El éxito también se guarda: doji, ya en `/`, lo lee una sola vez, enseña el aviso «Signed in as …» y lo borra; así el `303` de éxito va a un `/` limpio sin parámetros y la app no tiene que inventar cómo enterarse. El de un enlace caducado o ya usado **no se guarda**: no hay un intento al que atribuirlo, y así una página cualquiera no puede pisar con «expired» un resultado verdadero abriendo `/oauth/google`.

### El bloque «Google Drive» de Settings (respaldo)

Settings conserva el bloque, acortado, para quien oculte el control de la barra y para quien lo busque ahí (piezas 17 y 18 de `cuenta.html`). Es el mismo menú de la cuenta sin la cabecera de estado:

- **Sin sesión:** el texto de siempre, «Sign in with Google» y, si el control está oculto, «Show in the bar» (así se deshace «Hide from the bar»).
- **Con sesión:** el correo, el estado, «Sync now», «Sign out of this computer», «Revoke access…» y «Hide from the bar».
- **Aviso de estrecho:** a 390 px el menú Settings de hoy queda cortado (se ve «Se…» al borde), así que quien oculte el control en una pantalla estrecha no tendría cómo volver a entrar. Mientras la barra no sea responsive, «Hide from the bar» solo debería ofrecerse en pantalla ancha.

### «Sign out» y «Revoke access» son dos cosas

Decidido el 29/11/2026 ([#37](https://github.com/dojicharts/doji/issues/37)):

- **«Sign out of this computer»** borra la sesión de este ordenador y nada más. Los demás ordenadores siguen sincronizando. No lleva confirmación, es reversible (se vuelve a entrar) y en el menú no es rojo.
- **«Revoke access…»** quita el permiso de doji en la cuenta de Google: todos los ordenadores dejan de sincronizar y tienen que entrar de nuevo. Es lo que hoy hace «Sign out». Lleva confirmación y es la acción roja. El archivo de Drive no se borra.
- **Recordatorio para cuando se construya:** hay que cambiar también la política de privacidad de la web, que hoy dice que «Sign out» retira el permiso ([#37](https://github.com/dojicharts/doji/issues/37) lo pide, y se cambia a la vez en [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)).

### Reglas de comportamiento

- **«Syncing» no parpadea.** El estado solo se muestra tras ~1 segundo de transferencia real, o justo después de pulsar «Sync now». Las comprobaciones de fondo que no cambian nada (hoy, una por minuto) no muestran nada. Esto resuelve [#41](https://github.com/dojicharts/doji/issues/41).
- **El indicador se actualiza con el menú cerrado.** Hoy «Offline» solo se quita al reabrir el panel porque solo ese panel consulta el estado. El control de la barra tiene que estar suscrito siempre al estado, para que el punto pase de hueco a verde por sí solo. Esto resuelve [#42](https://github.com/dojicharts/doji/issues/42).
- **Foco del teclado después de cada acción** ([#43](https://github.com/dojicharts/doji/issues/43)):
  - tras «Sign out of this computer», el foco va a «Sign in» (el botón que ocupa su sitio);
  - tras «Sync now», el foco se queda en ese botón (por eso es `aria-disabled` y no `disabled`, que se lo quita);
  - al cerrarse una ventana, el foco vuelve al botón de la cuenta;
  - al abrir una ventana, el foco entra en ella, y Escape la cierra.
- **Lectores de pantalla.** El botón de la cuenta lleva el estado en su etiqueta, por ejemplo «Google Drive: synced, ana@example.com», y los cambios importantes se anuncian con `role="status"`. Las comprobaciones de cada minuto no se anuncian.
- **Forma, además de color.** Cada estado se distingue por su forma (círculo lleno, anillo, círculo hueco, rombo, cuadrado), para quien no distingue el rojo del verde, y por la etiqueta del botón. La palabra de estado va en el color del texto.
- **Los iconos no se mueven con la sesión iniciada.** La palabra de estado va a la izquierda de los iconos de la derecha, no dentro del control; al entrar o salir se desplazan, porque «Sign in» es más ancho que el círculo (aceptado).
- **Sin animación obligatoria.** El anillo de «syncing» está dibujado quieto; si se anima en la aplicación, debe pararse con `prefers-reduced-motion`.

## Cómo encaja con las mejoras pendientes

| Incidencia | Qué hace este diseño |
|---|---|
| [#63](https://github.com/dojicharts/doji/issues/63) Entrar, a la vista | Opción A, con «Hide from the bar» (solo en pantalla ancha, de momento) para quien no lo quiera; el bloque de Settings sigue ahí |
| [#65](https://github.com/dojicharts/doji/issues/65) Página de vuelta | Tarjeta de doji, claro y oscuro, móvil, botón claro y los cinco resultados (más abajo) |
| [#37](https://github.com/dojicharts/doji/issues/37) «Cerrar sesión» solo en este ordenador y «Retirar el permiso» aparte (y la web, [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)) | Dos acciones separadas en el menú, la segunda con confirmación; recordatorio de la política de privacidad |
| [#38](https://github.com/dojicharts/doji/issues/38) El aviso de «replaced» sobrevive a un reinicio | Estado dorado hasta pulsar «OK» o cerrar el menú tras mostrarlo; el diseño supone que el servidor lo guarda en disco, que es lo que pide [#38](https://github.com/dojicharts/doji/issues/38). Conserva las dos variantes del texto de hoy |
| [#36](https://github.com/dojicharts/doji/issues/36) Versiones distintas de doji | Hará falta un estado de aviso más. **No está dibujado**: el punto y la frase del menú ya lo admitirían, pero no se ha decidido su texto ni su color |
| [#40](https://github.com/dojicharts/doji/issues/40) Copias de más de 5 MB | Variante del estado de error, sin «Try now». Hecho sin límite: la variante de error de más de 5 MB ya no hace falta. |
| [#34](https://github.com/dojicharts/doji/issues/34) «Elegir copia» saldrá más a menudo | Ventana propia y no menú |
| [#41](https://github.com/dojicharts/doji/issues/41) «Syncing…» parpadea | Se muestra solo tras ~1 s de transferencia real |
| [#42](https://github.com/dojicharts/doji/issues/42) «Offline» no desaparece | El control de la barra se actualiza con el menú cerrado |
| [#43](https://github.com/dojicharts/doji/issues/43) Las acciones pierden el foco | Reglas de foco de arriba |
| [#62](https://github.com/dojicharts/doji/issues/62) Los dos idiomas | Los textos de los bocetos están en inglés, como la interfaz; cuando exista la traducción, la página de vuelta tendrá que leer el idioma elegido igual que el tema |

## La página a la que vuelve Google

Boceto: [`vuelta.html`](entrar-con-google/vuelta.html).

![La página de vuelta, escritorio oscuro](entrar-con-google/capturas/vuelta-escritorio-oscuro.png)

[Escritorio claro](entrar-con-google/capturas/vuelta-escritorio-claro.png) · [Estrecho oscuro](entrar-con-google/capturas/vuelta-estrecho-oscuro.png) · [Estrecho claro](entrar-con-google/capturas/vuelta-estrecho-claro.png)

Cada tarjeta se ve en su dirección limpia (`/oauth/google/done?result=ok|denied|expired|offline|unavailable`); sin `result` la dirección redirige a `/`. Una tarjeta centrada sobre el fondo del tema, con el logo de doji (dibujado dentro de la página, porque la política de contenido de hoy no deja cargar imágenes), un icono de resultado, un título, una frase, un botón principal «Back to doji» y, si procede, una nota al pie.

| Resultado | Título y texto | Icono |
|---|---|---|
| Éxito | «Signed in to Google Drive» · «doji will keep your settings in your Drive as ana@example.com.» · pie «Going back to doji…» | marca verde |
| Permiso denegado | «Sign-in cancelled» · «You didn't give doji access to Google Drive. Nothing changed; doji keeps working on this computer.» | cruz roja |
| Enlace caducado o ya usado | «This sign-in link has expired» · «Links last 10 minutes and work once. Start again from doji.» | reloj dorado |
| Sin conexión | «Couldn't reach Google» · «Check your internet connection and try again from doji.» | nube tachada gris |
| Google no terminó (`unavailable`, `not_configured`) | «Google didn't finish the sign-in» · «Something went wrong on the way back from Google. Try again from doji.» | círculo con «!» gris |

- **Los casos `unavailable` y `not_configured`** del servidor tienen una tarjeta neutra (quinta del boceto): no son culpa de la conexión del usuario, así que no usan el título «Couldn't reach Google» ni el icono de sin conexión.
- **El pie «Going back to doji…»** solo existe mientras la página intenta cerrarse o volver sola. Si el navegador no deja cerrar la pestaña (flujo (ii)), el pie pasa a «You can close this tab.»; con el flujo (i) no hay pie, porque no hay nada que cerrar.
- **Una sola acción: «Back to doji».** Reintentar se hace desde doji: el menú de la cuenta muestra el último resultado (cuando es de un regreso verdadero, ver arriba) y ofrece «Sign in with Google». Así la página sigue siendo estática y no existe una dirección que se pueda abrir para empezar un inicio de sesión.
- **El tema.** La página sigue el tema elegido en doji (el servidor lo lee de `state.json`) y, si no puede, `prefers-color-scheme`. Los bocetos enseñan `doji` y `light`; `midnight`, el tercer tema, usa sus propios colores de `packages/ui/theme/tokens.ts` y no necesita captura.
- **Móvil.** La tarjeta ocupa el ancho disponible y el botón, todo el ancho.

### Cómo vuelve sola a doji

Se comparan dos flujos. El navegador nunca deja que doji se traiga a sí mismo al frente desde otra pestaña, así que solo uno de ellos evita que quede una pestaña suelta.

**(i) En la misma pestaña (recomendado para la versión de navegador).**

1. «Sign in with Google» **espera a que se guarde, con un guardado normal, lo que haya pendiente** (ajustes y dibujos), y solo cuando ese guardado ha ido bien manda **su propia pestaña** a Google. Si el guardado falla, se queda donde está y muestra el error. No se apoya en el guardado de `pagehide`: ese guardado es de mejor esfuerzo (el navegador puede no terminar una petición enviada mientras la página se cierra; con un cuerpo por encima del límite de `keepalive` va como petición normal), y aquí el cambio perdido sería justo el que la entrada compara con Drive.
2. Google la devuelve a `/oauth/google?code=…&state=…`. El servidor cambia el código por los permisos.
3. Responde **`303 See Other`**: si salió bien, a `/`, y doji se abre con un aviso («Signed in as ana@example.com») y el control en «synced»; si no, a una dirección limpia como `/oauth/google/done?result=expired`, que enseña la tarjeta del resultado. El tipo de resultado viaja en esa dirección (no guarda nada secreto), así que recargarla repite el resultado sin guardar nada en el servidor; sin `result`, la dirección redirige a `/`.
4. El estado «Signing in» solo se ve si el usuario vuelve con «Atrás» o abre otra pestaña de doji: ver «Entrando, flujo (i)» arriba.
5. Ventajas: no queda ninguna pestaña suelta, no hay bloqueador de ventanas emergentes (hoy existe el enlace «Open the Google page» justo por eso) y no se abre una segunda pestaña de doji (cada pestaña abierta de doji mantiene una conexión y los navegadores permiten unas seis por sitio, según `docs/guia.md`).

**(ii) En una pestaña nueva (como hoy).**

1. La página de éxito intenta `window.close()` un segundo después. Chrome suele dejar que una pestaña abierta con `window.open` se cierre sola, y el navegador suele volver a la pestaña que la abrió; **no está garantizado** y no se ha probado aquí.
2. Si no se deja cerrar, la página se queda y «Back to doji» prueba `close()` antes de navegar a `/`, para no abrir una segunda pestaña de doji.
3. Hay que permitir ese script en la política de contenido (con un hash, porque hoy no se ejecuta ningún script), y hoy se abre con `noopener`, así que la pestaña de Google no tiene referencia a la de doji.

En los dos flujos doji **no puede traerse a sí mismo al frente**.

**Aplicación de escritorio (fase 4, [#56](https://github.com/dojicharts/doji/issues/56), fuera de este diseño).** La página se abriría en el navegador del sistema, no podría cerrarse sola ni poner la aplicación delante, y «Back to doji» necesitaría un enlace propio (`doji://`, con el plugin de enlaces profundos de Tauri).

### Cómo sale el código de la dirección

Google devuelve el navegador con `code` y `state` en la dirección. El `303` posterior significa que **esa dirección no es la que se queda en la barra, ni en el historial, ni en una captura**, y no necesita ningún script. La alternativa, `history.replaceState`, sí lo necesita y deja un instante la dirección con el código. De paso, recargar la dirección limpia vuelve a enseñar el mismo resultado, en vez del falso «link is no longer valid» de hoy (el servidor sigue gastando el intento de entrada antes de cambiar el código, como hoy, para que dos vueltas no puedan cambiar el código dos veces; lo que cambia es que el resultado viaja en la dirección limpia).

El código en sí es inofensivo una vez visto: sirve una sola vez, va atado a una clave de PKCE que solo conoce doji y se gasta al cambiarlo; además la cabecera `Referrer-Policy: no-referrer` ya evita que viaje a otros sitios. Quitarlo de la dirección es por orden, por el historial y por las capturas.

## Cómo se hicieron las capturas

- Capturas de las pantallas de hoy: doji arrancado en un puerto de pruebas con una carpeta de datos nueva (los valores por defecto), con `DOJI_OFFLINE=1`, de modo que no salen precios, logos ni Google, y con Chrome sin ventana. La sesión de Google de «Settings con sesión» es una respuesta simulada con una dirección falsa (`ana@example.com`). Por eso el gráfico dice «Could not load the data»: lo que importa es la barra.
- Capturas de los bocetos: Chrome sin ventana sobre los HTML, a 1440 px de ancho (escala 1) y a 390 px (escala 2, como un móvil), con el tema claro y el oscuro (`prefers-color-scheme`). Para que pesen poco, los PNG de los bocetos se guardan con una paleta de 256 colores que incluye, exactos, todos los colores de los temas (comprobado píxel a píxel: ningún píxel de esos colores cambia).
- La fuente es la del sistema (la que usa doji), así que en un Mac se verá distinta.
- El script de captura no está en el repositorio: solo se versionan los bocetos y las imágenes.
- Nada de `docs/` entra en el build de doji.
- Las capturas de hoy se tomaron sobre `2ee6ca4`. Entre ese commit y el `main` actual (`8db3f6c`) no cambiaron la barra, los temas ni el código de Google (`src/components/TopBar/`, `src/styles.ts`, `src/theme/` y `server/google*.ts`), así que siguen mostrando la aplicación de hoy.

## Decisiones para el dueño

Cada decisión lleva mi recomendación primero y, entre corchetes, la incidencia a la que alimenta. El dueño contesta en la PR; con esa aprobación, [#63](https://github.com/dojicharts/doji/issues/63) y [#65](https://github.com/dojicharts/doji/issues/65) se pueden cerrar a mano.

1. **¿Qué opción: A, B o C?** Recomendado: **A** (cuenta al final de la barra), por lo dicho arriba. [[#64](https://github.com/dojicharts/doji/issues/64)]
2. **Cómo se ve sin sesión.** Recomendado: texto «Sign in» con una nube en ancho y solo la nube en estrecho, y ofrecer **«Hide from the bar»**, que devuelve la entrada a Settings solamente (y «Show in the bar» para deshacerlo). Así no molesta a quien no lo use. Mientras la barra no sea responsive, «Hide from the bar» solo en pantalla ancha, porque Settings queda cortado a 390 px. [[#64](https://github.com/dojicharts/doji/issues/64)]
3. **Dónde vive «Revoke access».** Recomendado: **en el menú de la cuenta**, bajo «Sign out of this computer», con confirmación. La alternativa es dejarlo solo en Settings, más escondido pero más difícil de pulsar por error. [[#37](https://github.com/dojicharts/doji/issues/37) y [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)]
4. **Qué queda en Settings.** Recomendado: **mantener el bloque «Google Drive»** como respaldo, con las mismas acciones del menú de la cuenta, «Hide from the bar» o «Show in the bar» según el caso (ver arriba). [[#64](https://github.com/dojicharts/doji/issues/64)]
5. **«Settings replaced».** Recomendado: un **estado dorado que dura hasta pulsar «OK» o hasta cerrar el menú tras haberlo mostrado**, en lugar del texto rojo de la barra, con las dos variantes del texto (con y sin «Last change not saved»), más el aviso al instante cuando doji está abierto. [[#64](https://github.com/dojicharts/doji/issues/64)]
6. **«Choose a copy».** Recomendado: una **ventana**, no el menú. [[#64](https://github.com/dojicharts/doji/issues/64)]
7. **El flujo de vuelta.** Recomendado: **en la misma pestaña**, con `303`. La alternativa (pestaña nueva y `window.close()`) mantiene el flujo de hoy, pero deja pestañas sueltas cuando el navegador no deja cerrar. [[#66](https://github.com/dojicharts/doji/issues/66)]
8. **El tema de la página de vuelta.** Recomendado: **el de doji**, con `prefers-color-scheme` como respaldo. [[#66](https://github.com/dojicharts/doji/issues/66)]
9. **«Try again» en la página de vuelta.** Recomendado: **solo en doji**. La página tiene un único botón. [[#66](https://github.com/dojicharts/doji/issues/66)]
10. **La «G» de Google.** Recomendado: **solo texto**, «Sign in with Google». Usar la marca de Google ata a sus normas de marca (<https://developers.google.com/identity/branding-guidelines>). [[#64](https://github.com/dojicharts/doji/issues/64) y [#66](https://github.com/dojicharts/doji/issues/66)]
11. **Cómo se ve un éxito con el flujo (i).** Recomendado: **un aviso** («Signed in as …») y el control en «synced», no un mensaje dentro del menú: el menú está cerrado cuando doji se abre. La alternativa es abrir el menú solo. [[#64](https://github.com/dojicharts/doji/issues/64)]
12. **Cuánto dura «Signing in» con el flujo (i).** Recomendado: la barra **no** muestra el anillo; solo el menú avisa («You didn't finish signing in.»). Si no, la barra se quedaría hasta 10 minutos en «Signing in…» después de un «Atrás». Con el flujo (ii) sí hay anillo. [[#64](https://github.com/dojicharts/doji/issues/64)]
13. **Pulsar la palabra de estado.** Recomendado: **abre el menú de la cuenta**, igual que el círculo (blanco más grande, sin coste). La alternativa es que sea solo texto. Si lo es, mejor quitarle el aspecto de botón. [[#64](https://github.com/dojicharts/doji/issues/64)]
14. **Recordatorio, no decisión:** cuando se construya «Sign out» solo en este ordenador ([#37](https://github.com/dojicharts/doji/issues/37)), cambiar la política de privacidad de la web, que ya tiene su incidencia ([dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)); se hace a la vez. [[#37](https://github.com/dojicharts/doji/issues/37) y [dojicharts.github.io#3](https://github.com/dojicharts/dojicharts.github.io/issues/3)]

