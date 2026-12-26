# Rendimiento

Medición de toda la app y las mejoras que salieron de ella ([incidencia #163](https://github.com/dojicharts/doji/issues/163)). Las cifras son medianas y, entre paréntesis, el mínimo y el máximo de las repeticiones.

## Resumen

- **Con la lista quieta** (sin precios nuevos) doji ya no rehace el gráfico en cada refresco (salvo con el gráfico en euros o repitiendo el pasado, donde sigue igual que antes): el JavaScript en reposo baja de 9,2 a 0,4 ms por segundo.
- **Con precios en vivo** solo se vuelven a dibujar las filas que cambian y lo que de verdad cambia en el gráfico.
- **Cambiar a un símbolo ya visto** tarda un 44 % menos en Chrome.
- No cambia nada de lo que se ve ni cada cuánto se piden los datos.
- Arranque, tamaño de la app y peticiones siguen igual; lo más grande que queda por hacer está en [Lo que queda](#lo-que-queda).

## Antes y después

De `main` tal como estaba (`bbbcf43`) a todas las mejoras juntas, con 5 repeticiones alternadas salvo donde se dice otra cosa.

Casi todo se midió antes del último arreglo (que un indicador recién encendido se pinte). Con el código final se midieron los gestos, y en Chrome una comparación posterior (3 rondas en reposo, con precios sin el símbolo abierto y cambiando de símbolo) no vio diferencias fuera de la variación.

### Web (Chrome)

| Métrica | Antes | Después | Cambio |
|---|---:|---:|---:|
| Arrancar en frío, lista y gráfico listos (ms) | 349 (333–446) | 346 (318–394) | igual |
| Reposo: JavaScript (ms/s) | 9,2 (8,9–11,7) | 0,4 | −96 % |
| Reposo: tiempo ocupado (ms/s) | 9,9 (9,6–12,3) | 0,8 (0,8–0,9) | −92 % |
| Precios en vivo: JavaScript (ms/s) | 119 (116–125) | 96 (95–97) | −19 % |
| Precios en vivo: tiempo ocupado (ms/s) | 184 (182–191) | 159 (159–165) | −14 % |
| Precios sin el símbolo abierto: JavaScript (ms/s) | 30,8 (29,9–32,2) | 6,7 (6,7–6,8) | −78 % |
| Componentes dibujados en 10 s | 115.001 | 27.944 | −76 % |
| Cambiar a un símbolo ya visto (ms) | 121 (114–134) | 67 (66–69) | −44 % |
| Cambiar a un símbolo nuevo (ms) | 91 (89–115) | 84 (83–104) | igual |
| Cambiar de temporalidad (ms) | 65 (63–78) | 66 (64–70) | igual |
| Pasar el ratón por el gráfico: tiempo ocupado (ms) | 351 (338–356) | 392 (360–408) | +12 % (ver abajo) |
| Arrastrar el gráfico: tiempo ocupado (ms) | 1.029 (1.020–1.120) | 816 (783–833) | −21 % |
| Ampliar el gráfico: tiempo ocupado (ms) | 121 (119–145) | 110 (109–131) | igual |
| Fotogramas al arrastrar y ampliar (ms, mediana) | 16,7 | 16,7 | igual |
| Memoria de JavaScript tras tres rondas (MB) | 104 | 93 | −11 %, sin crecer |
| JavaScript de la app (KB) | 871 | 872 | igual |
| Peticiones al arrancar y en 60 s | | | las mismas |

Pasar el ratón salió peor en la sesión de los gestos: en las 5 parejas y con rangos que no se tocan, aunque la diferencia no llega a superar la regla. En una sesión anterior no cambiaba (365 → 359 ms). Al repetir los gestos con el equipo muy cargado (carga entre 5 y 19 durante la sesión) las medianas no sirven (pasar el ratón 546 → 416 ms, arrastrar 1.032 → 1.068), pero pareja a pareja «después» gastó más al pasar el ratón en 3 de 5 y menos al arrastrar en 4 de 5, entre un 18 % y un 33 %.

En esos gestos doji no trabaja más: en una cuenta aparte en Chrome (no está en `npm run perf`), con los mismos movimientos y sin ningún refresco dentro, las operaciones de dibujo son las mismas antes y después (224.677 al pasar el ratón y 1.141.276 al arrastrar), y los componentes dibujados son los mismos al pasar el ratón y un 76 % menos al arrastrar.

### Escritorio (macOS)

| Métrica | Antes | Después | Cambio |
|---|---:|---:|---:|
| Arrancar en frío hasta usable (ms) | 728 (722–811) | 722 (703–748) | igual |
| Reposo: procesador de la página (ms/s) | 29,4 (28,1–41,2) | 11,8 (9,8–14,4) | −60 % |
| Precios en vivo: procesador de la página (ms/s) | 323 (301–327) | 317 (299–329) | igual |
| Precios sin el símbolo abierto: procesador de gráficos (ms/s) | 78 (75–81) | 50 (50–53) | −36 % |
| Precios sin el símbolo abierto: proceso de la app (ms/s) | 24,8 (24,2–25,5) | 29,4 (28,7–30,1) | +19 % (ver abajo) |
| Cambiar a un símbolo ya visto: procesador de la página (ms) | 3.720 (3.710–3.830) | 2.440 (2.290–2.490) | −34 % |
| Filas dibujadas en 10 s | 3.700 | 333 | −91 % |
| La `.app` (KB) | 8.974 | 8.974 | igual |

Los gestos, con el código final, cada uno entre dos refrescos y 3 repeticiones:

| Procesador de la página | Antes | Después | Cambio |
|---|---:|---:|---:|
| Pasar el ratón (ms) | 270 (230–320) | 310 (280–350) | igual |
| Arrastrar (ms) | 530 (530–550) | 650 (590–960) | peor (ver abajo) |
| Ampliar (ms) | 470 (470–480) | 550 (470–730) | igual |

La última de esas repeticiones se midió con el equipo muy cargado, y de ahí los máximos. En la misma sesión el reposo de la página volvió a bajar (31,4 → 9,8 ms/s), igual que el procesador de gráficos sin el símbolo abierto (72 → 44) y las filas dibujadas (3.700 → 338).

**Lo que empeora en el escritorio.**

- **Arrastrar.** El procesador de la página sube: «después» gastó más que su «antes» en las 13 parejas medidas, contando las dos descartadas y las 3 en las que el «antes» era la app sin la mejora 2. En la primera sesión subía un 7 %, y frente a la app sin la mejora 2, un 9 % (en las dos había un refresco mezclado en el gesto, pero en la segunda las dos apps pagaban lo mismo por él), así que al menos una parte apunta a la 2. Los fotogramas no cambian (17 ms de mediana). En Chrome, en cambio, baja, y allí doji no dibuja más que antes; no se ha averiguado por qué WebKit gasta más.
- **El proceso de la app** con precios solo de otros símbolos subió unos 5 ms por segundo en la primera sesión. Al comparar la app sin la mejora 2 con la final dio 26,1 (25,5–26,8) frente a 27,4 (27,4–28,1), así que la 2 puede tener parte. La sesión de los gestos no lo repitió (22,2 → 22,9).

**La memoria** de la página varía demasiado entre sesiones para concluir nada: solo una de las tres rondas de la primera sesión superaba la variación (−17 %), y la misma app final dio en otra sesión una mediana por encima de la de «antes». El proceso de red de WebKit usó unos 2,4 MB más en la primera sesión y no en la de los gestos.

## Cómo repetirlo

```bash
npm run perf                                   # la web en un Chrome aparte, unos 30 minutos
npm run perf:native                            # la app de escritorio en macOS, unos 20 minutos
npm run perf -- --only live,renders --runs 5   # solo algunas cosas
```

Ninguna de las dos usa tu carpeta de datos ni el puerto de doji: levantan lo suyo en una carpeta temporal y un puerto libre. La de escritorio compila una app aparte (`doji-perf`, con su propio identificador) y abre su ventana, que tiene que quedar a la vista hasta que termine: si se tapa, la pasada falla y hay que repetirla.

Con `--out <fichero>.json`, lo medido se guarda tras cada escenario (en el escritorio, tras cada repetición). Úsalo en las pasadas largas: si un gesto falla porque un refresco cayó dentro, no se pierde lo anterior y basta medir lo que falte, por ejemplo `npm run perf -- --only gestures,memory,requests,sizes --out resto.json`.

Para comparar dos versiones, construye cada una dos veces (la segunda sin minificar, que es la que cuenta los componentes), mide las dos alternándolas, una repetición de cada vez para que vivan las mismas condiciones, y junta los resultados:

```bash
npx vite build --outDir <antes>                          # con la versión de antes puesta
npx vite build --outDir <antes-legible> --minify false
npx vite build --outDir <despues>                        # con la de después
npx vite build --outDir <despues-legible> --minify false

npm run perf -- --runs 1 --dist <antes> --readable <antes-legible> --out antes-1.json
npm run perf -- --runs 1 --dist <despues> --readable <despues-legible> --out despues-1.json
# …las dos últimas órdenes, cinco veces, con antes-2.json, antes-3.json…
npx tsx scripts/perf/report.ts --before antes-1.json --after despues-1.json   # un --before o --after por fichero
```

En el escritorio es igual: `npm run perf:native -- --build <carpeta>` compila la app de cada versión, y `--app <carpeta>/doji-perf.app` la mide.

Para ver la app sobre el mercado simulado, o hacer capturas: `npx tsx scripts/perf/server.ts --serve --dist dist`.

## Qué se mide

El mercado es simulado, con una semilla fija: 100 símbolos (`P001`…`P100`), uno de cada cuatro con 11.000 velas diarias y el resto con entre 3.000 y 6.000. La configuración lleva todas las columnas, todos los indicadores, 20 posiciones y 20 dibujos, así que es una app bastante más cargada de lo normal. El núcleo, el servidor y la interfaz son los de verdad; solo se sustituye la red.

| Escenario | Qué hace |
|---|---|
| `start` | Abrir la app y recargarla, hasta que la lista y el gráfico están listos |
| `idle` | 15 s sin precios nuevos |
| `live` | 15 s con 40 precios por segundo, uno de cada cinco del símbolo abierto |
| `live-quiet` | Lo mismo, pero ninguno del símbolo abierto |
| `renders` | Cuántos componentes se vuelven a dibujar en 10 s (aparte, con una compilación sin minificar) |
| `switch` | Cambiar a un símbolo ya visto, a uno nuevo y de temporalidad |
| `gestures` | Pasar el ratón, arrastrar y ampliar el gráfico, cada gesto entre dos refrescos del histórico |
| `memory` | Tres rondas por 30 símbolos, con la memoria tras cada una |
| `requests` | Peticiones al arrancar y durante 60 s, de la página y al proveedor |
| `sizes` | JavaScript de la web y del escritorio, y la app |

## Mejoras aplicadas

Una mejora se aplica solo si su cifra principal mejora al menos un 5 %, la diferencia supera la variación entre repeticiones y ninguna otra empeora más que su variación. Cada una se midió contra la anterior, con 5 repeticiones alternadas, en Chrome. En el escritorio no se midieron una a una, y en el total hay [dos cifras que no la cumplen](#escritorio-macos): arrastrar y el proceso de la app. Se dejan como excepción porque no se pierde ningún fotograma y lo que cuestan son milisegundos frente a lo que se ahorra en reposo y al cambiar de símbolo. Lo de arrastrar apunta, al menos en parte, a la 2, que con la regla aplicada también al escritorio no la cumpliría; la subida del proceso de la app no se repitió en la segunda sesión y no se sabe de qué viene. Después se corrigió un fallo de la 2: al encender un indicador, su dibujo podía no aparecer hasta que otra cosa repintara el gráfico (no cambia las cifras fuera de su variación).

### 1. El gráfico se queda como está si el refresco trae el mismo histórico

Cada 15 s llegaba un histórico idéntico y se volvían a calcular y a entregar todas las series. Ahora, si las velas, los dividendos y los splits son los mismos, se conservan los que ya estaban.

| Métrica | Antes | Después | Cambio |
|---|---:|---:|---:|
| Reposo: JavaScript (ms/s) | 8,9 (8,7–8,9) | 0,8 (0,8–0,9) | −91 % |
| Reposo: tiempo ocupado (ms/s) | 9,6 (9,3–9,6) | 2,6 (2,5–2,8) | −73 % |
| Cambiar a un símbolo ya visto (ms) | 116,5 (114,5–127) | 76 (75,3–77,2) | −35 % |

Con la bolsa abierta la última vela cambia en casi cada refresco, y entonces el gráfico se rehace como antes.

### 2. Lo pintado sobre el gráfico se repinta solo cuando cambia

Huecos, perfil de volumen, niveles, divergencias, marcas de resultados y la línea de la posición pedían repintarse con cada precio de cualquier símbolo de la lista.

| Con precios, ninguno del símbolo abierto | Antes | Después | Cambio |
|---|---:|---:|---:|
| JavaScript (ms/s) | 22,1 (21,9–22,4) | 14,1 (13,9–14,2) | −36 % |
| Tiempo ocupado (ms/s) | 87,4 (85,7–89,7) | 73,9 (70,6–76,7) | −15 % |

### 3. Solo se vuelven a dibujar las filas que cambian

Cada precio volvía a dibujar las 100 filas.

| Con precios | Antes | Después | Cambio |
|---|---:|---:|---:|
| Filas dibujadas en 10 s | 4.200 | 358 | −91 % |
| Componentes dibujados en 10 s | 114.812 | 27.944 | −76 % |
| JavaScript, con el símbolo abierto moviéndose (ms/s) | 112,4 (111,5–115,3) | 106 (102,6–107,7) | −6 % |
| JavaScript, sin él (ms/s) | 14 (13,9–14,1) | 6,7 (6,7–6,8) | −52 % |
| Tiempo ocupado, sin él (ms/s) | 73,3 (72,7–77) | 62,5 (61,4–65,5) | −15 % |

### 4. Un precio reutiliza los puntos del histórico

Cada precio del símbolo abierto creaba un objeto nuevo por vela y por serie. Ahora solo el último de cada una es nuevo. Los valores se calculan igual que antes; las velas semanales y mensuales se siguen construyendo enteras.

| Con precios, con el símbolo abierto moviéndose | Antes | Después | Cambio |
|---|---:|---:|---:|
| JavaScript (ms/s) | 109,1 (106,7–110,6) | 99,4 (98–102,3) | −9 % |

## Descartadas

Se probaron, no pasaron la regla y no están en el código.

| Mejora | Lo medido | Por qué no |
|---|---|---|
| Cargar las herramientas para las apps de IA solo cuando una pregunta (escritorio) | Arrancar en frío: 718 → 760 ms; página lista: 501 → 492 ms (8 repeticiones) | Aplaza unos 430 KB de JavaScript, pero el arranque no cambia más que la variación entre repeticiones |
| Que el navegador guarde los ficheros de `/assets/` (web) | Recargar: 188,6 → 189,6 ms (8 repeticiones) | En el propio equipo, volver a pedirlos no cuesta casi nada |

## Lo que queda

Propuestas que salen de las cifras, sin hacer: son cambios grandes o delicados.

- **Pedir solo lo nuevo del histórico (web).** Es lo que más pesa en la red: unos 20 MB al arrancar (los 24 primeros símbolos se piden por adelantado) y unos 6 MB por minuto después, porque cada 15 s se vuelve a mandar entero el del símbolo abierto. Con la configuración (`/api/state`) pasa algo parecido a menor escala: 150 KB por minuto. En el escritorio no hay HTTP entre la página y el núcleo.
- **Dar al gráfico solo un tramo del histórico, o cambiar de librería.** `lightweight-charts` rehace por dentro todos los puntos de una serie con cada `update`; en el perfil hecho al planificar era cerca de un tercio del JavaScript en vivo. Toca el zoom, los rangos, la escala y los dibujos.
- **Actualizar solo la última vela en el refresco**, con la bolsa abierta, en lugar de rehacer el gráfico cada 15 s.
- **Dibujar solo las filas visibles de la lista.** Afecta a arrastrar, al teclado y a la búsqueda del navegador.
- **Poner límite a los históricos que el núcleo guarda en memoria**, que crecen con cada símbolo distinto. Hay que cuidar de no perder lo que aún no está en disco.

## Límites de estas cifras

- El mercado es simulado: no miden la red ni los límites de Yahoo.
- El Chrome es sin ventana y puede pintar sin la tarjeta gráfica; los tiempos sirven para comparar, no como lo que verás en tu pantalla.
- Contar los componentes dibujados añade trabajo, así que va en una pasada aparte.
- La app de escritorio que se mide no es la que se publica: lleva el mercado simulado dentro de la ventana, y su procesador y su memoria cuentan también. Su memoria sirve para comparar antes y después, no para saber cuánta usa doji.
- La memoria se miró durante minutos, no durante horas o días.
- Solo macOS 26 en un Mac con Apple Silicon (M5, 16 GB). No se midió en Windows ni en Linux.
- El equipo tenía otro trabajo a la vez (carga entre 3 y 23) y una parte se midió con batería, la sesión de los gestos entera. Alternar las dos versiones lo compensa en la comparación, no en las cifras absolutas.
- Sesión de los gestos en el escritorio: se descartaron las pasadas en las que la ventana quedó tapada o cayó un refresco dentro de un gesto, y se quedó en 3 repeticiones.
