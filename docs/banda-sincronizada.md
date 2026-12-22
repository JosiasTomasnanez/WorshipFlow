# La banda, en la misma parte

Un equipo dirige y los demás ven lo mismo al mismo tiempo: la parte, el compás, el golpe y la letra
por donde va. Es un requisito de la Etapa 3. Acá está decidido cómo va a funcionar, para que lo que
se haga antes no lo complique.

## Qué ve cada uno

- **El que dirige** es el equipo conectado a la consola. Es el único que suena.
- **Los demás** se suman desde su celu o tablet y eligen qué ver: letra grande, solo acordes, la
  mezcla. Lo que elige cada uno no cambia nada en los otros.
- **Permisos:** al sumarse solo miran. El que dirige le da el permiso de manejar a quien quiera, por
  ejemplo a quien canta, y lo puede sacar cuando quiera.
- **Si a un celu se le corta el wifi**, su pantalla sigue sola y se acomoda al volver. El sonido no
  depende de la red en ningún caso.

## Por qué no se nota la demora

Por la red no viaja sonido ni «ahora cambiá de parte». Viaja un dato chico: *a tal hora íbamos por
tal compás, y en tal compás se salta al coro*. Cada pantalla dibuja con su propio reloj, así que da
igual si el mensaje tardó 5 o 200 milisegundos.

Para eso cada equipo tiene que saber cuánto difiere su reloj del que dirige. Lo pregunta varias veces
y se queda con la respuesta más rápida, que es la que menos esperó en el camino. Medido con dos
navegadores conectados entre sí, sin servidor en el medio y con demoras de wifi simuladas:

| Red | Ida y vuelta: típica / mala | Peor error del reloj |
| --- | --- | --- |
| Normal | 15 / 175 ms | 1,5 ms |
| Cargada, con uno de cada diez mensajes perdidos | 75 / 280 ms | 5,4 ms |

Una pantalla cambia cada 16 milisegundos: con ese error, los equipos se ven iguales.

Los saltos se deciden antes de que ocurran, porque siempre esperan al compás, y el aviso llega a
tiempo. La excepción es un «saltar ya» pedido sobre el final de un compás: ahí una pantalla lejana
puede cambiar una fracción de segundo más tarde.

## Cómo se conectan

Directo entre equipos, por el wifi del lugar (WebRTC). Una página segura no puede hablarle a otro
equipo de la red de ninguna otra manera.

- **Con internet:** el que dirige muestra un código corto y los demás lo escriben o lo escanean. El
  servidor los presenta y no interviene más. Si después se corta internet, siguen conectados.
- **Sin internet:** se escanean un código QR el uno al otro. Una vez por equipo.

## Lo que hay que probar en el lugar

- **Muchas redes de invitados no dejan que los equipos se vean entre sí.** Si pasa, hace falta otra
  red del mismo router o un router propio, que no necesita internet.
- Los navegadores ocultan la dirección de cada equipo detrás de un nombre que se busca en la red
  local (mDNS), y algunas redes bloquean esa búsqueda.
- Un celu con la pantalla apagada se desconecta. En el modo en vivo la pantalla queda prendida.

## Lo que ya está preparado

- El motor dice en qué muestra exacta va, a qué hora, y si hay un salto pendiente y cuándo ocurre
  (`Status` en `apps/web/src/audio/protocol.ts`). Es justo lo que hay que mandar.
- La pantalla se dibuja solo a partir de eso (`live/look.ts`): le da igual si viene de su propio
  motor o de otro equipo.
- El orden de una canción es un dato chico, separado del audio (`song/arrangement.ts`): los demás ven
  el mismo sin tener las pistas.
