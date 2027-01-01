# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Colosos de Cobre: batallas de robots por equipos, en línea y en el navegador. TypeScript de punta a punta, Three.js, WebSockets (`ws`) y Vite. La interfaz, los comentarios y los nombres de los tests van en español rioplatense.

## Comandos

```bash
npm run dev          # servidor + Vite en http://localhost:3000
npm run typecheck    # no hay linter; esto y los tests se corren antes de subir un cambio
npm test
npm run build        # compila el cliente a dist/
npm start            # sirve dist/ (necesita el build)

# Un solo archivo, o un solo test por nombre
node --test --test-timeout=60000 --test-force-exit tests/world.test.ts
node --test --test-force-exit --test-name-pattern="fijar y disparar" tests/world.test.ts

# Balance: partidas entre bots. Argumentos: [partidas por modo y mapa] [modo] [mapa] [semilla]
npm run balance
npm run balance -- 400 muerte
```

- En desarrollo, los cambios de `client/` se ven al instante; los de `server/` o `shared/` necesitan reiniciar `npm run dev`.
- `tests/server.test.ts` levanta un servidor real en el puerto 3907 y tarda unos 15 s; los demás no usan la red.
- Después de tocar números de robots, armas o mapas, medir con `npm run balance`. Para saber si un mapa es parejo hacen falta unas 400 partidas: con 60, un 60/40 puede ser azar.
- Variables: `PORT` (3000) y `MAX_CLIENTS` (300). `/salud` responde si el servidor está vivo.

Páginas que sólo existen en desarrollo:
- `/?prueba`: campo de tiro para probar armas (`client/dev/pruebas.ts`).
- `/dev/lamina.html`: lámina de personajes. Parámetros como `r` (robot), `giro`, `arma`, `equipo`, `silueta` y `cerca` están en `client/dev/lamina.ts`.

## Restricciones de TypeScript

Node (>= 22.18) ejecuta los `.ts` directamente, sin compilar el servidor. Por eso los imports llevan la extensión `.ts`, los tipos se importan con `import type`, y no se puede usar sintaxis que genere código (`enum`, propiedades declaradas en el constructor).

La imagen de Docker final sólo lleva `server/`, `shared/`, `dist/` y las dependencias de producción: el servidor no puede importar nada de `client/`, y Vite se importa sólo con `--dev`.

## Arquitectura

**El servidor manda y el cliente predice.** `shared/` tiene las reglas que usan los dos lados.

- `server/world.ts` simula la partida a 30 ticks por segundo, sin saber nada de red: recibe entradas, avanza con `step()` y deja eventos. Por eso los tests y el informe de balance lo usan directo, con un `rng` propio. En la simulación, el azar sale de ese `rng` y no de `Math.random`, para que las partidas se puedan repetir.
- `server/room.ts` maneja la sala: gente, bots de reemplazo, reconexión y envío de snapshots. `server/index.ts` tiene HTTP, WebSocket y el reloj que hace avanzar todas las salas.
- `server/bots.ts` genera las mismas entradas que una persona, sin ventajas escondidas. `server/nav.ts` les calcula la grilla de caminos a partir del mapa.
- Las salas viven en la memoria del proceso: no se puede correr más de una instancia.

**Predicción.** `client/battle.ts` mueve el robot propio con el mismo `stepMover` de `shared/physics.ts` que usa el servidor. Cuando llega un snapshot, vuelve a la posición confirmada y repite las entradas pendientes (`reconcile`). A los demás robots los interpola. En consecuencia:
- Toda regla de movimiento nueva va en `shared/physics.ts`. Si queda de un solo lado, el robot propio pega tirones.
- El empujón entre robots está escrito dos veces, en `world.ts` y en `nudge()` de `battle.ts`: se cambian juntos.
- El servidor consume una entrada por persona y por tick, en orden (`queueInput`).

**Protocolo** (`shared/protocol.ts`). Lo esporádico viaja en JSON (`ClientMsg`, `ServerMsg`); entradas y snapshots, en binario. Al cambiar un campo binario hay que tocar el `encode` y el `decode`, y la predicción tiene que usar el valor ya redondeado (`quantizeMove`). Todo lo que manda un cliente se valida en `server/index.ts`.

**Mapas** (`shared/maps.ts`). Se define la mitad y se refleja con un giro de 180°, para que ningún equipo tenga ventaja. El ambiente visual de cada mapa está en `MOODS`, en `client/render/world.ts`.

### Robots y armas

Los números y el aspecto están separados:

| | Reglas y balance | Aspecto |
|---|---|---|
| Robots | `shared/robots.ts` (`power` multiplica el daño de todas sus armas) | `client/render/looks.ts` |
| Armas | `shared/weapons.ts` | modelo en `client/render/guns.ts`; efectos y sonido en `client/weaponFx.ts` |

Para sumar un robot: agregarlo a `RobotId` y `ROBOTS`, y darle cuerpo en `LOOKS`. Si falta el cuerpo, `typecheck` avisa.

No hay modelos ni texturas de robots en archivos: todo se esculpe en código.
- `client/render/forms.ts` (`Forge`) tiene las herramientas de modelado y hornea la sombra de los rincones en los vértices.
- En `looks.ts` las medidas son metros, con el origen en la cadera, +z hacia adelante y +x hacia la izquierda del robot. Las piezas móviles van en `bits`.
- El color `EQ` marca lo que se tiñe con el color del equipo. Se resuelve en el shader, así que la geometría se arma una sola vez y sirve para los dos equipos.
- `client/render/robots.ts` anima: esqueleto, apoyo de los pies, retroceso y gestos.
- `client/render/paint.ts` da el acabado pintado. La parte exclusiva de robots está detrás de `#define ROBOT`; la ciudad usa el mismo material sin eso.

### Efectos y sonido

- `client/weaponFx.ts` tiene los números de cada arma. Un arma que no figura ahí usa los efectos viejos, que están en `fx.ts` y `audio.ts`.
- `client/render/fx.ts` coordina; cada cosa vive en su módulo (`flashes`, `tracers`, `particles`, `shells`, `marks`, `billows` para fuego y humo con volumen, `bodies` para los proyectiles, `bolts` para haces y electricidad), sale en una llamada de dibujo y usa memoria reservada una sola vez. No crear objetos ni luces por disparo.
- El servidor calcula los impactos contra un cilindro; `client/render/surface.ts` busca la chapa visible más cercana. Es sólo visual.
- Un material nuevo por arma o por pieza sale caro: preferir marcar vértices, como hace `heatable` con los caños.
- `stage.ts`: el bloom existe sólo en calidad alta. Si bajan los FPS, `watch()` reduce efectos, después el filtro de pintura y al final la resolución.
- La carga de las armas de energía (`charge` en `battle.ts`) sale del tiempo desde el último tiro de cada cañón. Es dibujo: no cambia la espera ni delata a un robot en la niebla.
- Mirar cada efecto también desde la cámara del jugador: los tiros propios se ven de punta, y ahí una estela linda de costado puede tapar al blanco.
- Las grabaciones van en `client/sonidos/<file>-N.ogg`, se cargan solas y se anotan en `CREDITOS.md`. Si faltan, suena la versión sintetizada.

`prototipo/` es la versión vieja para un jugador y no se usa.
