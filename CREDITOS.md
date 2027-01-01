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
| `avispero-disparo-1` a `4` | Escopeta, llamarada y soplido, con un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `avispero-motor-1` y `2` | Horno y soplido, en bucle | Red Library |
| `avispero-explosion-1` a `4` | Explosiones cortas, con escopeta y un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `canon-disparo-1` a `4` | Escopeta y Mosin Nagant más graves, con un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `canon-explosion-1` a `4` | Explosiones, con un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `mortero-disparo-1` a `3` | Explosión corta y golpe de metal, con un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `mortero-silbido-1` y `2` | Silbido de fuego artificial más grave, en bucle | Red Library |
| `mortero-explosion-1` a `3` | Explosiones graves, con un chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `explosivo-chapa-1` a `4` | Golpes de metal pesado | Red Library |
| `explosivo-cascotes-1` a `3` | Golpes secos encadenados y caída de escombros | Red Library |
| `aguja-carga-1` a `3` | Pistola de rayos que sube de tono, zumbido de tubo eléctrico y herramienta eléctrica | Red Library |
| `aguja-disparo-1` a `4` | Chasquido de AK-47, trueno, Mosin Nagant grave y la pistola de rayos al revés | Red Library y The Free Firearm Sound Library |
| `aguja-chapa-1` a `3`, `aguja-piedra-1` a `3` | Metal o piedra, más vapor que chilla | Red Library y The Free Firearm Sound Library |
| `arco-disparo-1` a `5` | Herramienta eléctrica entrecortada, trueno y chasquido de AK-47 | Red Library y The Free Firearm Sound Library |
| `arco-chapa-1` a `4`, `arco-piedra-1` a `3` | Metal o piedra, con chisporroteo eléctrico | Red Library y The Free Firearm Sound Library |

- **The Free Firearm Sound Library**, CC0: <https://opengameart.org/content/the-free-firearm-sound-library>
- **Red Library**, CC0, en Internet Archive: por ejemplo <https://archive.org/details/Red_Library_Explosions>

Los demás sonidos se sintetizan en el navegador (`client/audio.ts`).

## Cómo sumar o cambiar un sonido

1. Guardalo en `client/sonidos/` como `<nombre>-1.ogg`, `<nombre>-2.ogg`, etcétera. El `<nombre>` es el campo `file` de ese sonido en `client/weaponFx.ts`.
2. Anotá acá de dónde salió y con qué licencia.

Si un archivo falta o no carga, suena la versión sintetizada.
