# Cambios de doji

Qué cambia en cada versión, contado para quien usa doji. El detalle de cada función está en la [guía](docs/guia.md).

Tu versión sale en la terminal al arrancar con `npm start`, detrás de `doji@`.

## Sin publicar

- Al cambiar de acción, el gráfico muestra el precio de la acción elegida desde que lo conoce y avisa mientras lo busca.
- Las velas que abren y cierran al mismo precio se ven en un color neutro. Así, en el gráfico diario de USD/EUR ya no aparecen meses enteros en verde.

## 0.5.0 (28/12/2026)

- doji gasta menos procesador, sobre todo con listas largas: casi nada mientras no se mueve ningún precio, algo menos cuando llegan en vivo, y vuelve antes a una acción que ya habías visto. Se ve y se actualiza igual que siempre.
- El precio de antes de abrir y de después de cerrar la bolsa se ve también en el gráfico: una línea con su precio y su porcentaje en el eje, naranja o azul según la sesión, que se mueve en vivo y se quita al abrir el mercado.
- La app de escritorio avisa en la barra de arriba cuando hay una versión nueva lista, con un botón para reiniciar en el acto y un enlace a lo que trae; en Mac y con el AppImage sale también la notificación del sistema, y el aviso está en tu idioma.
- Con la lista ordenada por una columna, las filas ya no cambian de sitio solas cuando cambian los precios: se recolocan al pulsar la cabecera y, si todo está ya en su sitio, ese clic invierte el orden.

## 0.4.0 (06/12/2026)

- Si Yahoo deja de responder, la barra de arriba lo avisa y dice si doji está usando tus claves de reserva o lo último que tenía guardado; el aviso se quita solo cuando Yahoo vuelve.
- La cinta de mercados que había bajo la barra de arriba ya no está y el gráfico ocupa su sitio. Una configuración guardada, exportada o en Google Drive que aún la tenga se abre igual, sin avisos.
- En la barra de la izquierda, la pequeña esquina que abre el menú de cada grupo de herramientas ya solo sale al pasar el ratón por su botón o al llegar con el teclado, y la barra queda más limpia; en pantallas táctiles se sigue viendo siempre.
- El menú "Chart" es más corto: el tipo de gráfico pasa a un icono de la barra de arriba, y la escala, el cursor y la moneda se eligen con botones segmentados; "%" y "log", abajo a la derecha junto al eje de precios, se activan y desactivan con un clic.
- Los menús de la barra de arriba llevan una flecha, se recorren con las flechas del teclado, se cierran con Esc y ya no cambian de ancho; medias, líneas y dibujos comparten la misma paleta de 16 colores con selector para cualquier otro, y "Connect" y "Save … key" ya parecen botones.
- El filtro de la lista ya no ocupa una fila: es un embudo en la cabecera, junto a las columnas. Con un filtro puesto se ve en color y con un punto, al pasar el ratón dice cuál es y cuántas acciones lo cumplen, y su menú lleva también "Edit filter", "Save as list" y "Clear filter"; se abre y se recorre también con el teclado.
- Los paneles bajo la lista ("Position", "Company", "News" y "Notes") son ahora una sola barra de pestañas: plegados ocupan una fila y la lista gana ese alto. Se abre uno cada vez, un punto avisa si la acción tiene nota o posición, se recorren con el teclado y este navegador recuerda cuál estaba abierto y su alto.
- Siete temas más en el botón de la paleta, con los colores oficiales de cada uno en toda la interfaz y en el gráfico: Dracula, Catppuccin, One Dark Pro, Tokyo Night, Gruvbox, Nord y Solarized, que es claro. En el selector, cada tema enseña una muestra con el fondo del gráfico, sus velas y su color de acento. Las etiquetas de los dibujos naranja y verde claro llevan ahora texto oscuro en todos los temas, que se lee mejor.
- "Settings" ya no es un menú largo que obliga a hacer scroll: es una ventana con secciones a la izquierda ("General", "Data", "Alerts", "Accounts" y "Configuration") que se cierra con Esc, con la × o con un clic fuera, se usa entera con el teclado y abre en la última sección que usaste. El tema también se elige en "General", y cada clave de reserva y Telegram ocupan una fila con su estado, su botón y la explicación detrás de ⓘ.
- "Indicators" es ahora un panel con buscador, agrupado en "On the price", "Panes", "Signals" y "Marks", con un interruptor por indicador, sus ajustes tras un engranaje para que la lista no crezca, cuántos hay activos y "Reset to defaults"; la leyenda del gráfico tiene fondo, pone nombre a cada valor y, al pasar el ratón o con el teclado, deja ocultar, configurar o quitar cada indicador; la barra de una línea seleccionada sale junto a ella sin tapar la leyenda. Lo que ocultas se guarda con tu configuración; un ordenador con un doji anterior avisará de que otro usa uno más nuevo.

## 0.3.0 (05/12/2026)

- Tu aplicación de IA (Claude, ChatGPT, Copilot…) ya puede conectarse a la app de escritorio, sin Node: en "Settings", "Connect your AI" te da lo que tienes que pegar. Lo que cambia sale en la app en unos segundos y llega a tu Google Drive como cualquier otro cambio; si la app está cerrada, tu IA la abre sin ventana.

## 0.2.0 (04/12/2026)

- La app de escritorio se actualiza sola: busca versiones nuevas al abrirse y cada seis horas, comprueba que son de doji y, en Mac y con el AppImage, deja instalada la nueva para la próxima vez que la abras; en Windows y con los paquetes de Ubuntu, Debian o Fedora la instala al salir con «Quit doji» (en Linux pide tu contraseña). La versión que trae esto hay que descargarla a mano una vez.
- En la app de escritorio, exportar la configuración, exportar una lista y guardar la imagen del gráfico ya funcionan: se abre el diálogo de guardar del sistema, en tu carpeta de Descargas, y el archivo se guarda entero.
- doji ya habla español además de inglés, en el navegador y en la app de escritorio: por defecto usa el idioma de tu sistema y lo cambias en "Settings" › "Language", al momento y sin recargar. La elección viaja con tu configuración. Siguen en inglés la frase de las alertas cuando saltan y algunos menús del sistema.
- En la app de escritorio ya puedes entrar con Google: se abre tu navegador, y al terminar doji vuelve delante con tu configuración guardada en tu Google Drive, como en el navegador.
- La app de escritorio sigue en la barra de menús (Mac) o en la bandeja del sistema (Windows y Linux) al cerrar la ventana y sigue vigilando tus alertas: avisa con una notificación del sistema y por Telegram aunque la ventana esté cerrada.
- En "Settings", "Open doji when the computer starts" abre la app al encender el ordenador, sin ventana, y abrirla otra vez enseña la que ya estaba en marcha.
- Al importar una configuración desde "Settings", doji enseña antes qué trae y qué hay ahora, avisa de lo que no puede leer y no acepta la copia de la configuración guardada de un doji más nuevo; con eso puedes pasar a la app de escritorio lo que tenías en el doji del repositorio.
- En el menú de la cuenta y en "Settings", "Sign out of this computer" cierra la sesión de Google Drive solo en ese ordenador: los demás siguen sincronizando. Para quitar a doji el permiso en todos está "Revoke access…", que pregunta antes.
- Una configuración de más de 5 MB ya se guarda en Google Drive y se trae de allí.
- Primera versión de la app de escritorio: abre doji en su propia ventana, sin Node ni terminal. En Mac se instala con el archivo de cada versión en GitHub Releases, para Apple Silicon e Intel; como doji no paga la firma de Apple, la primera vez hay que abrirla desde Ajustes del Sistema, «Privacidad y seguridad». En Windows se instala con el instalador de cada versión, sin permisos de administrador; como doji no paga la firma de Microsoft, la primera vez Windows avisa y hay que pulsar «Más información» y «Ejecutar de todas formas». En Linux se instala con el paquete de cada versión para Ubuntu y Debian o para Fedora, o se abre sin instalar con el AppImage, después de darle permiso de ejecución.
- Con Google Drive y todos tus ordenadores actualizados, doji intenta juntar lo que cambias en cada uno (por ejemplo, una nota en uno y una bandera en otro) en vez de quedarse con una sola copia entera; y si en Drive vuelves a una versión anterior, se queda esa en todos.
- Un ordenador sin configuración ya no sube nada a Drive hasta que cambias algo en él.
- Si doji no puede leer entera tu configuración (por ejemplo, tras editarla a mano), ya no la toma por la de fábrica, ni la cambia ni la sube a Drive: te dice qué falla y espera a que la corrijas o le pidas seguir sin eso, guardando antes una copia; solo si no se lee nada de ella y en Drive hay una copia buena, la recupera sin preguntar.
- El aviso de que Drive ha cambiado tu configuración ya no se pierde al reiniciar doji, y "Settings" puede avisarte de que otro de tus ordenadores usa un doji más nuevo o más antiguo.
- Si Yahoo falla, además de Twelve Data ahora puedes poner en "Settings" tu clave gratuita de Alpha Vantage, para ver precios diarios recientes en el gráfico, y la de Finnhub, para el último precio de las acciones de EE. UU. en tus listas (las alertas siguen esperando a Yahoo).
- Tu IA ya no da por hecho que todo viene de Yahoo: el resumen de un gráfico dice de dónde sale cada dato y, al revisar una lista, qué acciones vienen de una fuente de reserva.
- La guía da una ruta nueva para conectar tu IA a doji. Si ya la conectaste, sigue funcionando: no tienes que cambiar nada.
- En "Settings", Google Drive ya no dice "Syncing…" cada vez que mira si hay cambios, "Offline" se quita solo al volver la conexión y, si usas el teclado, ya no pierdes el sitio al entrar, salir o elegir copia.
- Entrar con Google ya no deja pestañas sueltas: se hace en la misma pestaña, la página de vuelta tiene el aspecto de doji (también si cancelas, el enlace ha caducado o no hay conexión) y el código de Google no se queda en la dirección.
- Si usas el teclado, ya no pierdes el sitio en "Settings" al conectar, enlazar o desconectar Telegram ni al guardar o quitar una clave de reserva, y al cerrar con Escape "Settings", "Indicators", "Chart" o las alertas, el foco vuelve a su botón.
- La leyenda del RSI o del MACD sigue a su panel mientras arrastras la línea que lo separa, sin tener que mover el ratón.
- Con muchas alertas seguidas, una pestaña ya no guarda por su cuenta una configuración que solo había recargado: deja de salir sin motivo el aviso de que otra pestaña la cambió y ya no deshace lo que una alerta acababa de apuntar.
- Puedes entrar con Google desde "Sign in", al final de la barra de arriba, y ver ahí con qué cuenta has entrado y si Drive está al día, con un aviso cuando Drive cambia tu configuración y una ventana para elegir copia; si no lo usas, se puede ocultar.
- Lo que dibujas, tú o tu IA, mientras doji usa una fuente de reserva ya no cambia de precio cuando Yahoo vuelve, aunque doji no tuviera nada guardado de esa acción.
- Con doji en marcha en dos ordenadores que guardan en Google Drive, cada alerta llega una sola vez a Telegram. Para saberlo, doji espera unos diez segundos y mira Drive antes de mandarla, así que con Drive esos avisos tardan esos segundos de más; si el ordenador que debía mandarla no puede, la manda otro unos segundos después.
- Una alerta ya no salta sin que el precio la cruce cuando doji vuelve a oír un precio en vivo que ya conocía, ni con el precio que guardaba de una acción que había dejado de vigilar.

## 0.1.0 (29/11/2026)

La primera versión de esta lista: todo lo que trae doji hasta ese día. Necesita Node 26 o posterior.

### Gráfico

- Acciones, ETF, divisas, criptomonedas, índices y futuros, en velas diarias, semanales o mensuales.
- Precios en vivo en la lista, en el título de la pestaña y en la última vela. Las bolsas europeas llegan con 15 minutos de retraso.
- Velas, barras, línea, área o línea base, con escala normal, logarítmica, en porcentaje o indexada a 100, que también puedes invertir.
- Una imagen del gráfico con el botón de la cámara.
- Dos gráficos de la misma acción lado a lado, cada uno con su periodo.
- Vista en euros: cada vela se convierte con el tipo de cambio de su día.
- Rangos rápidos (de 1M a All) y un campo para ir a una fecha.
- Modo repetición ("Replay"): oculta el futuro y avanza vela a vela.
- Cada acción recuerda la parte del gráfico que estabas viendo.
- Cinta de mercados que puedes editar, gráfico a todo el ancho (`Alt+W`) y buscador que se abre al escribir una letra.
- Atajos de teclado: `?` los enseña todos.
- Tres temas: Doji, Midnight y Light.

### Indicadores

- Volumen, RSI, MACD, Bandas de Bollinger y hasta seis medias móviles, simples o exponenciales.
- Soportes y resistencias automáticos, perfil de volumen, patrones de velas, huecos sin cerrar y divergencias del RSI.
- Marcas de resultados (en verde si llegaron a lo esperado o lo superaron, en rojo si no y en gris si no hay estimación) y de dividendos.

### Dibujos

- Líneas de tendencia, horizontales y verticales, rayos horizontales, canales, rectángulos, zonas, texto, flechas y una regla para medir.
- Posiciones largas y cortas con objetivo, stop, relación beneficio/riesgo y, si indicas tu cuenta y el riesgo, cuántas acciones comprar.
- Color, grosor, trazo y opacidad a tu gusto, y texto sobre las líneas. doji recuerda el último aspecto de cada tipo.
- Una lista con los dibujos de cada acción para ocultarlos o borrarlos, botones para ocultarlos o fijarlos todos a la vez, y deshacer con `Cmd+Z` o `Ctrl+Z`.

### Alertas

- Sobre líneas de tendencia y horizontales, rayos horizontales, posiciones, el RSI, tus medias móviles o el movimiento del día.
- Saltan aunque no tengas ninguna pestaña abierta, mientras doji esté en marcha y el ordenador encendido y despierto. Con una pestaña abierta avisan en pantalla y con una notificación; si enlazas un bot, también te llegan por Telegram.
- Las de líneas y posiciones pueden saltar una sola vez o en cada cruce (como mucho una vez al día), y hasta la fecha que elijas.
- Un historial con las últimas 100 alertas.

### Listas

- Varias listas con secciones, iconos, banderas de colores, orden por columna y ancho ajustable.
- Precios de antes y después de la sesión, y columnas a elegir: RSI, distancia al máximo de las últimas 52 semanas, volumen frente a su media, próximos resultados y distancia al soporte o la resistencia más cercanos.
- Filtros guardados, sobre una lista o sobre todas.
- Tus posiciones (cuántas acciones tienes y a qué precio), con su ganancia en la lista y en el gráfico.
- Importar listas de TradingView o de un CSV, y exportarlas.

### Paneles y calendario

- Ficha de la empresa, noticias, una nota por acción y calendario de resultados de tus listas.
- Si lo activas, tu lista marca las empresas que presentan resultados en 7 días o menos.

### Conectar tu IA

- Tu aplicación de IA puede leer tus listas, gráficos, noticias y resultados, dibujar líneas, cambiar dibujos (también los tuyos), poner alertas, escribir o sustituir notas y crear o cambiar listas. No puede borrar listas enteras ni tus dibujos, y no ve cuántas acciones tienes ni a qué precio las compraste salvo que lo actives.

### Tus datos

- Todo se guarda en tu ordenador, con copias automáticas, y puedes exportar tu configuración e importarla.
- Si quieres, entra con Google para guardar tu configuración en tu propio Drive y usarla en varios ordenadores.
- Si Yahoo deja de responder, doji enseña el último histórico guardado. Con una clave gratuita de Twelve Data, pide ahí el histórico diario de acciones y ETF de EE. UU., criptomonedas y divisas.

### Arreglado

- doji ya no se queda en blanco si mueves el ratón sobre el gráfico mientras se rehace, por ejemplo al activar o quitar el RSI.
- Con dos o más pestañas a la vista ya no se queda ninguna bloqueada (hasta cinco pestañas abiertas).
- El último cambio ya no se pierde al cerrar la pestaña cuando tienes muchas notas largas.
- Al cerrar la bolsa, la vela del día ya no falta si Yahoo aún no ha dado su cierre: se usa el último precio de ese día.

Lo que doji no hace o hace a medias está en los [límites conocidos](docs/guia.md#límites-conocidos).
