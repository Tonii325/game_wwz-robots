# Colosos de Cobre

Batallas de robots por equipos, online y en el navegador. Cada jugador arma un mazo de 5 robots y sale a pelear en una ciudad pintada a mano. Si faltan jugadores, los bots completan la partida.

![El taller, donde se elige el modo y se arma el mazo](docs/taller.jpg)

| Plaza Cenit | La Fosa |
| --- | --- |
| ![Pelea en Plaza Cenit](docs/plaza-cenit.jpg) | ![Pelea en La Fosa](docs/la-fosa.jpg) |

## Arrancar

Hace falta [Node.js](https://nodejs.org) 22.18 o más nuevo.

```bash
npm install
npm run dev
```

Abrí <http://localhost:3000>. Los cambios del cliente se ven al instante; si tocás `server/` o `shared/`, reiniciá el comando.

Para jugar con gente de tu misma red, que entren a `http://TU-IP:3000`. Es posible que Windows te pida permiso para dejar pasar la conexión.

## Cómo se juega

| Tecla | Acción |
| --- | --- |
| W A S D | Moverte |
| Mouse | Mirar. El enemigo que tenés más al centro queda fijado solo |
| Clic izquierdo y derecho | Arma principal y secundaria |
| Espacio | Habilidad |
| E o rueda | Fijar a otro enemigo |
| Tab | Marcador |
| K (mantener) | Abandonar el robot |
| 1 a 5 | Elegir robot al salir |

**Modos**

- **Captura la baliza** (5 contra 5): cinco balizas. El equipo que tiene más le va bajando la reserva al otro.
- **A muerte** (5 contra 5): cada robot del mazo es una vida. Gana el equipo que deja al otro sin robots.
- **Todos contra todos** (8 jugadores): los robots se reparan y vuelven. Gana quien llega primero a 10 destruidos.

«Jugar» te mete en una partida pública. «Crear sala privada» te da un código de 4 caracteres para pasarles a tus amigos, y ahí elegís modo, mapa, dificultad de los bots o jugar sin bots.

**Robots**

![Los 12 robots](docs/robots.jpg)

| Rol | Robots | Para qué sirven |
| --- | --- | --- |
| Tanque | Bastión, Yunque, Caldera | Mucha vida, poco daño, lentos. Aguantan el frente |
| Explorador | Colibrí, Espectro, Grillo | Muy rápidos y frágiles. Capturan balizas más rápido que nadie |
| Asalto | Estoque, Vigía, Tormenta | Mucho daño, poca vida, velocidad normal |
| Equilibrado | Nómada, Boticario, Pescador | Un poco de todo, con habilidades de apoyo y control |

Cada robot tiene una habilidad propia y dos armamentos para elegir. Está todo desbloqueado desde el principio.

## Publicarlo en internet

El juego necesita su servidor prendido, así que no alcanza con un hosting de archivos como GitHub Pages. Sirve cualquier servicio que corra Node o Docker y acepte WebSockets (por ejemplo Render, Railway, Fly.io o un VPS).

- Comando de instalación y compilación: `npm ci --include=dev && npm run build`
- Comando de arranque: `npm start`
- Control de salud: `/salud`

También hay un `Dockerfile`:

```bash
docker build -t colosos .
docker run -p 3000:3000 colosos
```

| Variable | Para qué | Valor si no la ponés |
| --- | --- | --- |
| `PORT` | Puerto | 3000 |
| `MAX_CLIENTS` | Conexiones simultáneas | 300 |

Dos cosas a tener en cuenta:

- **Elegí una región cerca de tus jugadores.** Es lo que más cambia cómo se siente.
- **Usá una sola instancia.** Las salas viven en la memoria del proceso: con dos copias, un código creado en una no existe en la otra.

## Cómo está hecho

TypeScript de punta a punta, [Three.js](https://threejs.org) para el 3D y WebSockets para la red. Node corre el servidor directamente, sin compilarlo.

| Carpeta | Qué hay |
| --- | --- |
| `shared/` | Reglas que usan el servidor y el cliente: robots, armas, modos, mapas, física y formato de los mensajes |
| `server/` | `world.ts` simula la partida, `room.ts` maneja las salas, `bots.ts` y `nav.ts` son los bots, `index.ts` es la red |
| `client/` | `battle.ts` es la partida vista desde el navegador, `render/` dibuja, `ui/` son las pantallas |
| `tests/` | Pruebas de reglas, mapas y servidor |
| `scripts/` | Informe de balance |
| `client/sonidos/` | Grabaciones de las armas. Origen y licencia, en [CREDITOS.md](CREDITOS.md) |
| `prototipo/` | La primera versión del juego, de un solo jugador. No se usa |

El servidor decide todo: posiciones, disparos y daño. El cliente adelanta tu propio movimiento y tus disparos en pantalla para que respondan en el acto, y se corrige con lo que confirma el servidor. Por eso una regla de movimiento nueva va en `shared/physics.ts`, donde la usan los dos.

### Cambiar cosas

- **Balance:** los números están en `shared/robots.ts` y `shared/weapons.ts`. `power` multiplica el daño de todas las armas de un robot y es la perilla más cómoda.
- **Cómo se ve y suena un arma:** `client/weaponFx.ts`. Para probarla, con `npm run dev` abrí http://localhost:3000/?prueba (o el botón "Campo de pruebas" del taller): dispara cada arma y deja oír por separado el disparo y el impacto. No existe en la versión publicada.
- **Un robot nuevo:** agregalo en `shared/robots.ts` y dale un cuerpo en `client/render/looks.ts` (`npm run typecheck` avisa si falta). Aparece solo en el taller y en los mazos de los bots.
- **Cómo se ve un robot:** su diseño está en `client/render/looks.ts`, las armas en `client/render/guns.ts` y las herramientas para esculpir en `client/render/forms.ts`. Para mirarlos sin jugar, con `npm run dev` abrí http://localhost:3000/dev/lamina.html. Con `?silueta` los ves a contraluz y con `?r=nomada&giro=3` uno solo de espaldas; las demás opciones están al principio de `client/dev/lamina.ts`.
- **Un mapa nuevo:** se define la mitad en `shared/maps.ts` y la otra se refleja sola, así ningún equipo tiene ventaja. Su clima (cielo, luces, colores) va en `client/render/world.ts`.

Después de tocar el balance, medilo. Este comando hace jugar a los bots entre sí y muestra cómo rinde cada robot:

```bash
npm run balance               # 24 partidas por modo y mapa
npm run balance -- 400 muerte # muestra grande de un solo modo
```

### Antes de subir un cambio

```bash
npm run typecheck
npm test
```
