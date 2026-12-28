# La banda, en la misma parte

Un equipo dirige y los demás ven lo mismo al mismo tiempo: la parte, el compás, el golpe y la letra por
donde va.

## Cómo se usa

1. En la app de Android, o en el [programa para la compu](./publicar.md#windows-mac-y-linux-con-el-programa), entrar
   a **Banda conectada** y prender **Compartir por el wifi**. Queda prendido para las próximas veces.
2. Los demás entran de una de estas dos maneras:
   - **Con la app:** en **Banda conectada**, escriben el número de cuatro cifras, o lo escanean ahí mismo. La app busca
     sola al que dirige, y todo se ve adentro de ella.
   - **Sin la app:** apuntan la cámara del celu al código que aparece, o escriben la dirección y el número en su
     navegador. No instalan nada: sirve cualquier celu, tablet o compu, también un iPhone.
3. Cuando se abre una canción o un repertorio, les aparece solo.

No hace falta internet, solo que todos estén en el mismo wifi. Si en el lugar no hay, sirve la **Zona wifi**
de un celu, aunque dirija una compu.

La primera vez, Windows pregunta si WorshipFlow puede usar la red, y una Mac puede preguntarlo también. Hay que decir
que sí: si no, a los demás no les abre.

## Qué ve cada uno

- **El que dirige** es el equipo conectado a la consola. Es el único que suena.
- **Los demás** ven la letra, los acordes, la parte que viene y el repertorio. Lo que cada uno acomoda en
  **Mi pantalla** vale solo ahí: si ve la letra, los acordes o los dos, si los acordes van como `C D E`, `Do Re Mi` o en
  números, y la cejilla, que los cambia a la forma que hace la mano.
- **Indicaciones y notas:** arriba de la letra aparece lo que quien arma la canción les indicó a todos en esa parte, y lo
  que cada uno se anotó para él en **Mis notas**.
- **En una tele o en un proyector** se puede ver la letra sola, en grande y en fondo negro. Se elige al entrar,
  o después en **Mi pantalla**:
  - **Letra para la gente:** hasta cuatro renglones por vez, sin acordes. Pasa sola medio compás antes, así la
    llegan a leer, y en los solos la pantalla queda negra. Con la tecla `B` se apaga y se prende.
  - **Letra para los coristas:** suma en qué parte van y cómo empieza lo que sigue.
- **Permisos:** al entrar solo miran. Quien dirige elige a quién dejar manejar, y desde ese equipo aparecen
  los mismos botones. También lo pueden pedir ellos: un punto amarillo avisa sin tapar nada.
- **La mezcla, desde donde están los parlantes:** quien puede manejar tiene además la vista **Mezcla**, con los
  volúmenes, los lados, el solo y los medidores del equipo que dirige. Lo que se mueve en uno se ve en el otro, y
  dos personas pueden mover cosas distintas a la vez. La canción la guarda el equipo que dirige.
- **Si a un celu se le corta el wifi**, su pantalla lo dice, sigue sola y se acomoda al volver. El sonido no
  depende de la red en ningún caso.

## Un equipo de respaldo

Un segundo equipo con la app puede seguir al que dirige sin sonar, y entrar si el primero falla.

1. Pasarle el mismo repertorio, con **Pasar canciones por el wifi** o en un archivo. Tiene que ser la misma copia: así las
   canciones, los órdenes y los tonos son los mismos.
2. Conectarlo a la consola **por su propio cable**, en otros dos canales.
3. En el que dirige, prender **Compartir por el wifi**. En el de respaldo, abrir el repertorio, entrar a **Banda** y poner
   el código que muestra el otro. La dirección la encuentra la app.
4. Desde ahí pasa solo a la canción que abran en el otro, y dice **Listo para entrar**.

Si el primero se apaga, se toca **Tomar la posta**: entra en el compás que viene, donde iría la canción, y la banda no
para. No entra nunca solo. Si lo único que falló es el wifi, el primero sigue sonando y no hay que hacer nada.

También sirve para cambiar de equipo con los dos sonando. Si en el primero le dieron permiso para manejar, se calla solo
en el momento justo; si no, hay que bajarlo en la consola.

Los celus que miraban al primero no pasan solos al segundo: entran de nuevo, con la dirección de ese.

Funciona entre celus y tablets con Android y el programa para la compu. Un iPhone puede mirar, pero no quedar de respaldo.
En una compu, Chrome puede preguntar si WorshipFlow puede usar la red local: hay que decir que sí.

## Cómo se encuentran

La app pregunta por el wifi «¿hay alguien dirigiendo?» y el que dirige contesta en qué puerto atiende. El número de cuatro
cifras no viaja en esa pregunta: se usa recién para entrar. Hay redes de lugares grandes que no dejan que un equipo le
hable a todos los demás. Ahí la app lo dice, y se entra con la dirección o con el código de la cámara.

La cámara se usa solo mientras se escanea, y la imagen no sale del equipo.

## Por qué no se nota la demora

Por la red no viaja sonido ni «ahora cambiá de parte». Viaja un dato chico: *a tal hora íbamos por tal
compás, y en tal compás se salta al coro*. Cada pantalla dibuja con su propio reloj, así que da igual si el
mensaje tardó 5 o 200 milisegundos. Mientras la canción sigue derecho, casi no hace falta mandar nada.

Para eso cada equipo tiene que saber cuánto difiere su reloj del que dirige. Lo pregunta varias veces y se
queda con la respuesta más rápida, que es la que menos esperó en el camino.

| Prueba | Diferencia entre las dos pantallas |
| --- | --- |
| Con el servidor de verdad y dos navegadores en la misma computadora | 17 milisegundos, un solo cuadro de pantalla |
| Con demoras de wifi simuladas, de 8 a 180 milisegundos por mensaje | Menos de 20 milisegundos en lo que se oye |

Los saltos se deciden antes de que ocurran, porque siempre esperan al compás, y el aviso llega a tiempo. La
excepción es un «saltar ya» pedido sobre el final de un compás: ahí una pantalla lejana puede cambiar una
fracción de segundo más tarde.

## Cómo está hecho

- **El que dirige es también el servidor.** Atiende a los demás en el puerto 7070: les da la página (`banda.html`) y
  después les va contando qué pasa. Un navegador común no puede atender a otros: por eso lo hace la app de Android
  (`Band.java`) o, en una compu, un programa aparte (`crates/wf-desk`). Los dos pasan las mismas pruebas.
- **El programa de la compu** le muestra la app solo a esa compu, en `localhost`, y le habla por una conexión
  (`band/desk.ts`). Abre una ventana de Chrome o de Edge con sus propios datos, así las canciones no se van al limpiar
  el navegador de todos los días, y se cierra solo cuando se cierra la ventana.
- La página de los demás llega **sin `https`**, porque en una red local no hay cómo tenerlo. Ahí el navegador
  no deja guardar la página para abrirla sin red ni pedir que la pantalla quede encendida. Para lo segundo se
  repite un video mudo de un segundo; por si algún equipo no lo respeta, la pantalla también dice qué cambiar
  en los ajustes.
- **La banda no sale a internet.** Android llama «acceso a internet» a cualquier uso de la red, también la del
  lugar, y por eso figura entre los permisos. La página de la app tiene prohibido ir a internet, salvo a la carpeta de
  Drive que conecten.
- Un equipo entra con un código de cuatro números. Quien no lo pone bien espera un segundo para probar de
  nuevo. Con **Cambiar el código** salen todos.
- Un toque de quien maneja lleva qué estaba viendo y a qué hora. Si tardó, o si mientras tanto el botón pasó
  a ser otro, no se hace.
- **El de respaldo** entra como uno más, y con lo que le llega sabe en qué compás va el otro y a qué hora empieza el que
  sigue. Busca el primero al que llega a tiempo (`band/entrance.ts`), prepara la canción desde ahí y la suelta a esa hora
  exacta (`Stage.join`). En las pruebas queda a menos de 100 milisegundos del otro.
- La pantalla de los demás es la misma que la del que dirige: se dibuja a partir de los mismos datos
  (`live/look.ts`), y le da igual si vienen de su propio motor o de otro equipo.

El código está en `apps/web/src/band`. `npm run test:e2e` levanta los dos servidores de verdad, el de Java y el
de la compu, y los prueba con varios navegadores.

## Lo que hay que probar en el lugar

- **Muchas redes de invitados no dejan que los equipos se vean entre sí.** Si pasa, hace falta otra red del
  mismo router o un router propio, que no necesita internet.
- Un celu con la pantalla apagada se desconecta, y al prenderlo vuelve solo. Si se apaga mientras miran, hay
  que alargar el tiempo de bloqueo en sus ajustes.
- Los auriculares por Bluetooth atrasan el sonido. El click se escucha por cable, como siempre: esto es solo
  para mirar.

## Lo que falta

- Dirigir desde un iPhone o un iPad. Va a necesitar internet solo para presentar a los equipos entre sí; lo que se
  dicen después es lo mismo.
