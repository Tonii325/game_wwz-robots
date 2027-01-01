# Créditos

## Sonidos

Las grabaciones de `client/sonidos/` salen de bibliotecas **CC0** (dominio público): se pueden usar, modificar y vender sin permiso ni mención. Se recortaron, mezclaron y ecualizaron para el juego.

| Archivos | Qué es | Fuente |
| --- | --- | --- |
| `repetidora-disparo-1` a `5` | Disparos de AK-47, AR-15 y Mosin Nagant, más un golpe de chapa | The Free Firearm Sound Library y Red Library |
| `repetidora-eco-1` a `3` | Cola de disparos de AK-47 al aire libre | The Free Firearm Sound Library |
| `repetidora-chapa-1` a `5` | Golpe de metal que queda resonando, con un ataque de metal chico | Red Library |
| `repetidora-piedra-1` a `4` | Golpes secos, acelerados, con un toque de metal | Red Library |
| `repetidora-vaina-1` a `4` | Metal chico | Red Library |

- **The Free Firearm Sound Library**, CC0: <https://opengameart.org/content/the-free-firearm-sound-library>
- **Red Library**, CC0, en Internet Archive: por ejemplo <https://archive.org/details/Red_Library_Explosions>

Los demás sonidos se sintetizan en el navegador (`client/audio.ts`).

## Cómo sumar o cambiar un sonido

1. Guardalo en `client/sonidos/` como `<nombre>-1.ogg`, `<nombre>-2.ogg`, etcétera. El `<nombre>` es el campo `file` de ese sonido en `client/weaponFx.ts`.
2. Anotá acá de dónde salió y con qué licencia.

Si un archivo falta o no carga, suena la versión sintetizada.
