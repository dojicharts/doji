# Colaborar en doji

> **In English:** issues are welcome in English or Spanish; pick the matching [template](https://github.com/dojicharts/doji/issues/new/choose). Every change goes through a pull request with an English [Conventional Commits](https://www.conventionalcommits.org/) title, must pass `npm test` and `npm run build` on Node 26, and is squash merged. The rest of this guide is in Spanish.

## Un fallo o una idea

Abre una incidencia con su [plantilla](https://github.com/dojicharts/doji/issues/new/choose), en español o en inglés.

El plan está en [PENDIENTES.md](PENDIENTES.md): qué queda por hacer, en qué orden y las decisiones ya tomadas. Cada tarea pendiente es una incidencia. Antes de ponerte con una, mira sus etiquetas:

| Etiqueta | Qué quiere decir |
|---|---|
| `en-curso` | Alguien la está haciendo. |
| `bloqueada` | Espera a otra; el motivo está en la descripción. |
| `decide-el-dueño` | Necesita al dueño: aprobar, comprar o probar en sus dispositivos. |

## Preparar el entorno

Necesitas Node 26 o posterior (`.nvmrc`). Si no puedes escribir en el repositorio, haz un fork. Clónalo, crea una rama para tu cambio y, en la carpeta de doji:

```bash
npm install
npm run dev   # servidor y Vite con recarga en caliente: http://127.0.0.1:5173
```

Para tocar `apps/native` (la app de escritorio) necesitas además Rust y los requisitos de Tauri para tu sistema, que están en [`apps/native/README.md`](apps/native/README.md#requisitos). El resto no los necesita.

Los comandos se ejecutan siempre desde la raíz. Para añadir un paquete a una de las partes: `npm install <paquete> -w packages/ui` (o la carpeta de la parte que lo use).

doji guarda en `data/`. Para no tocar tus datos mientras pruebas: `DOJI_DATA_DIR=/tmp/doji-prueba npm run dev`. Si otro doji ya usa el puerto 4780, `npm run dev` no arranca, para no enseñar ni cambiar sus datos: ciérralo, o usa otro puerto y otra carpeta con `PORT=4790 DOJI_DATA_DIR=/tmp/doji-dev-4790 npm run dev`.

Qué hay en cada carpeta, en el [README](README.md#desarrollo).

## Comprobar el cambio

```bash
npm test        # Vitest
npm run build   # tipos (tsc) y compilación (Vite), de la app web y de la ventana de la app de escritorio
```

Son las dos comprobaciones de código que hace GitHub Actions en cada pull request.

- Los tests van junto al código que prueban: `*.test.ts` corre en Node y `*.test.tsx` en jsdom. Sus nombres empiezan por «Should».
- `apps/server/boundaries.test.ts` falla si una parte importa de otra que no debe: `packages/core/` solo importa de sí misma y de `packages/shared/` (ni Node ni paquetes; sus tests aparte), `packages/shared/` solo de sí misma, `apps/server/` no importa de `packages/ui/`, `apps/mcp/` no importa de `apps/server/` ni de `packages/core/`, `packages/mcp/` (las herramientas para la IA, que sirven `apps/mcp/` y la ventana de `apps/native/`) solo importa de sí misma, de `packages/shared/` y de lo de `packages/ui/` que no es interfaz (`domain/` y `state/appReducer`), con el SDK de MCP y `zod` como únicos paquetes, `apps/native/` no importa de `apps/server/` ni de `apps/mcp/` y lo que corre en su ventana (todo menos `src-tauri/` y `vite.config.ts`) solo importa de `packages/` y de los paquetes de Tauri y React y el SDK de MCP, y `packages/ui/` no importa de `apps/mcp/`, de `packages/mcp/` ni de `mcp/`, de `packages/core/` solo importa tipos (con `import type`, en `packages/ui/api/inProcessClient.ts`) y no habla con doji más que por su cliente (`packages/ui/api/`).
- Esas reglas comparan la carpeta a la que lleva cada ruta, así que las partes se importan entre sí por rutas relativas. El mismo test falla si alguna importa a otra por su nombre (`@doji/…`).
- `npm run build` falla además si `packages/core/` usa algo que solo existe en Node, como `Buffer` o `process` (`tsconfig.core.json`).
- Si cambias algo que afecte a la velocidad o al consumo, mídelo antes y después con `npm run perf` (web) o `npm run perf:native` (escritorio): [docs/rendimiento.md](docs/rendimiento.md) cuenta cómo.
- `npm run smoke` recorre la app en Google Chrome. No corre en GitHub Actions: pásala en tu ordenador si cambias la interfaz, las alertas, las fuentes de datos o el servidor MCP, siempre con una carpeta de datos de prueba. Los pasos están en la [guía](docs/guia.md#prueba-completa-en-chrome).
- Rust no se compila en las comprobaciones de cada pull request, solo al publicar una versión. Si cambias `apps/native`, pasa en tu ordenador `npm run native:build && npm run smoke:native` (la segunda arranca la app compilada, en una carpeta de datos de prueba y sin más puertos que los libres que elige el sistema en `127.0.0.1`) y, tras `npm run build`, `cargo fmt --manifest-path apps/native/src-tauri/Cargo.toml -- --check`, `cargo clippy --manifest-path apps/native/src-tauri/Cargo.toml --all-targets -- -D warnings` y `cargo test --manifest-path apps/native/src-tauri/Cargo.toml`.

Si cambia lo que ve o hace quien usa doji, actualiza [docs/guia.md](docs/guia.md) en el mismo pull request y, si se puede comprobar en Chrome, añade un paso a `scripts/smoke.ts`. Apúntalo también en [CHANGELOG.md](CHANGELOG.md), bajo `## Sin publicar` (si no está, créalo encima de la versión más nueva), en una línea en español llano, sin nombres de archivos ni de funciones.

## El pull request

- Nada va directo a `main`: cada cambio entra por un pull request.
- El título va en inglés y sigue Conventional Commits: `feat: add market ticker`, `fix(watchlist): keep the order`.
  - Tipos: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` y `revert`.
  - El ámbito, entre paréntesis, es opcional y va en minúsculas, números y guiones.
  - El texto empieza por minúscula o número y no acaba en punto.
- Si hace una tarea, la descripción lleva `Closes #N` para cerrar su incidencia.
- Tienen que pasar `tests`, `build` y `conventional-title`. Si es tu primera aportación, GitHub espera a que el mantenedor las apruebe para ejecutarlas.
- Se fusiona con squash, y solo así: el título y la descripción del pull request pasan a ser el commit de `main`. La rama se borra sola si está en este repositorio.

## Versiones

doji se numera `1.2.3`, con una sola versión para todas sus partes y plataformas. La que manda está en el `package.json` de la raíz, y las partes de doji la leen de ahí: sus `package.json` no llevan versión.

- El primer número sube si al actualizar hay que hacer algo a mano o se pierde algo. Mientras sea 0, en ese caso sube el segundo.
- El segundo sube si hay algo nuevo.
- El tercero sube si solo hay arreglos.

Al subir un número, los de su derecha vuelven a 0: con algo nuevo, de `0.1.3` se pasa a `0.2.0`.

Para publicar una versión nueva:

1. `npm run release -- 0.4.0` (o `patch`, `minor` o `major`, que suben el número que toca), desde la carpeta de doji, con `git` y `gh` en una cuenta que pueda subir ramas y abrir pull requests en `dojicharts/doji`. Abre el pull request `chore: raise the version to 0.4.0`, con `package.json` y `package-lock.json` subidos y `## Sin publicar` pasado a `## 0.4.0 (DD/MM/AAAA)`, con la fecha del día. Trabaja en una copia aparte, así que tu carpeta y tu rama quedan como estaban. Con `--dry-run` (`npm run release -- 0.4.0 --dry-run`) enseña los cambios sin subir nada. Falla si `## Sin publicar` no está o está vacío, si el número no es mayor que el de `main` o si ya existe la etiqueta o la rama de esa versión.
2. Cuando ese pull request entra en `main`, GitHub Actions crea la etiqueta `v0.4.0` en su commit y, en la misma ejecución, compila los instaladores de Mac, Windows y Linux y publica la versión en GitHub Releases ([cómo](apps/native/README.md#publicar-una-versión)), con la actualización automática firmada que leen las apps instaladas ([cómo](apps/native/README.md#actualizaciones)). La web enlaza siempre a la última versión publicada, así que la enseña sola. Si un job falla, «Re-run failed jobs» en esa ejecución de Actions.

Cualquier otro cambio en `main` no crea etiqueta ni publica nada: solo lo hace subir el número de `package.json`.

`npm test` falla si los números no coinciden.

Si algo falla para todos a la vez (por ejemplo, Yahoo cambia su acceso y doji enseña «Yahoo is not answering» a todo el mundo), el arreglo sale el mismo día: su pull request (`fix: …`; lo que habla con Yahoo está en `packages/core/provider/`) y, en cuanto entra, `npm run release -- patch`. Al fusionarse el pull request de versión que abre, se publica: las apps instaladas encuentran la versión un minuto después de abrirse, o en seis horas si ya estaban abiertas. El doji del repositorio se actualiza con `git pull`.

Para probar la publicación sin publicar de verdad, sube a mano una etiqueta con sufijo (`git tag v0.4.0-prueba <commit>` y `git push origin v0.4.0-prueba`): sale como prerelease, que ni las apps ni la web ven. Bórrala después con `gh release delete v0.4.0-prueba --cleanup-tag --yes`.

Si la ejecución de `main` falló, se arregla con «Re-run failed jobs» (o «Re-run all jobs», que reutiliza la etiqueta ya creada). Subir a mano la etiqueta de una versión (`git tag v0.4.0 <commit>` y `git push origin v0.4.0`) también publica, pero solo si la ejecución de `main` no llegó a crearla: no la subas a mano nada más fusionar, porque esa ejecución ya la crea y publica.
