# Publicar la app

La app se publica sola: cuando un cambio llega a `main` y pasa todas las pruebas, GitHub la sube a
Cloudflare. Hay que conectar las dos cuentas una sola vez. Se puede hacer desde el celular y es
gratis; no pide tarjeta.

Cloudflare cambia seguido sus pantallas. Si un nombre no coincide, buscá el más parecido.

## 1. Crear la cuenta

1. Entrá a <https://dash.cloudflare.com/sign-up> y creá la cuenta. Confirmá el correo.
2. En el menú, abrí **Workers & Pages** y buscá **Your subdomain**. Es la parte de la dirección que
   va a ver todo el mundo: `worshipflow.loquediga.workers.dev`. Si tiene algo personal, tocá
   **Change** y elegí otro nombre. Conviene hacerlo ahora: si la dirección cambia después, cada
   equipo tiene que descargar todo de nuevo.
3. En esa misma pantalla, en **Account Details**, está el **Account ID**. Tocá el botón de copiar:
   hace falta en el paso 3.

## 2. Crear la clave

1. En el menú, abrí **Manage account**, **Account API tokens** y tocá **Create Token**.
2. Elegí **Edit Cloudflare Workers**. Puede aparecer como plantilla, con un botón **Use template**, o
   dentro de una lista que dice **Custom**.
3. Si pregunta a qué se aplica, elegí tu cuenta y, en **Zone**, todas.
4. Tocá **Continue to summary** y después **Create Token**.
5. Copiá la clave. Se muestra una sola vez.

La clave permite publicar en tu cuenta. No la mandes por chat ni la pongas en ningún archivo: va
solamente en el paso 3. Si alguna vez se te escapa, borrala en esa misma pantalla y creá otra.

## 3. Guardarlas en GitHub

En el repositorio, abrí **Settings**, **Secrets and variables**, **Actions**. En el celular quizás
tengas que pedir el sitio de escritorio en el navegador. Con **New repository secret** agregá estos
dos:

| Nombre                  | Valor                  |
| ----------------------- | ---------------------- |
| `CLOUDFLARE_API_TOKEN`  | La clave del paso 2    |
| `CLOUDFLARE_ACCOUNT_ID` | El Account ID del paso 1 |

## 4. Que el repositorio sea público

La licencia pide que quien use la app pueda ver el código. Este ya lo es. En una copia propia se cambia en
**Settings**, **General**, al final de la página, **Change visibility**: quedan a la vista el código, su
historial y las pruebas viejas de la pestaña **Actions**. Las claves del paso 3, no.

## 5. Publicar

Se publica solo cuando llega un cambio a `main`. Si `main` ya estaba al día, abrí la pestaña
**Actions**, entrá a la última corrida y tocá **Re-run all jobs**. Tarda unos diez minutos. La
dirección aparece al final del paso **Publicar**.

## 6. Instalarla en cada equipo

Se abre la dirección una sola vez, con internet, y queda como una app más, con su ícono. No hace falta
ninguna tienda.

Sirve un equipo con el navegador de mediados de 2023 o más nuevo. En iPhone y iPad eso es iOS 16.4 en
adelante. En Android, si algo se ve raro, actualizá **Chrome** y **Android System WebView** desde Play
Store.

| Equipo | Cómo |
| ------ | ---- |
| Android | En Chrome, tocá **Instalar en este equipo**. Si no aparece: el menú de tres puntos, **Agregar a la pantalla principal** e **Instalar** |
| iPhone y iPad | En Safari, tocá **Compartir** y **Agregar a inicio**. Si ofrece **Abrir como app web**, dejalo prendido |
| Windows y Mac | En Chrome o Edge, tocá **Instalar en este equipo** |

En iPhone y iPad conviene instalarla antes de armar nada: lo que se guarda en Safari no pasa a la app
instalada. Lo que ya esté en Safari se pasa con un archivo: tocá **Llevarla a otro equipo** al ajustar una
canción, o **Llevarlo a otro equipo** en un repertorio. Si la app alguna vez queda en blanco, o dice que no se
puede abrir la página, cerrala del todo y abrila otra vez.

Después abrí **Probar este equipo**. En un minuto dice si sirve para tocar en vivo y qué conviene
ajustar.

### Android con el instalador (APK)

Es la misma app, armada como instalador. Lo que suma: sigue sonando aunque se pase a otra app,
[comparte la pantalla con la banda](./banda-sincronizada.md) por el wifi, y abre una canción tocando su ZIP en
WhatsApp o Drive. Lo que pierde: no se actualiza sola, cada versión nueva se instala a mano.

1. Abrí el archivo `worshipflow.apk` en el celu.
2. Android pregunta si dejás instalar desde ahí (el navegador, Archivos, WhatsApp). Aceptá y volvé.
3. Si aparece un aviso de **Play Protect**, es porque no viene de la tienda: **Más detalles** e
   **Instalar de todos modos**.

Las versiones nuevas se instalan igual, encima de la que está, y las canciones quedan. Para eso hace
falta la clave del punto que sigue.

### Windows, Mac y Linux con el programa

También es la misma app, en un solo archivo que no se instala: se abre y listo. Lo que suma:
[comparte la pantalla con la banda](./banda-sincronizada.md) por el wifi, y anda sin internet desde la primera vez.
Necesita Chrome o Edge; Windows ya trae Edge. Lo que pierde: no se actualiza sola.

| Equipo | Archivo | La primera vez |
| ------ | ------- | -------------- |
| Windows | `WorshipFlow.exe` | Avisa que protegió la PC, porque no conoce el programa: **Más información** y **Ejecutar de todas formas** |
| Mac | `WorshipFlow-mac.zip` | No deja abrirlo. Dentro de la hora: **Configuración del Sistema**, **Privacidad y seguridad**, abajo de todo, **Abrir igualmente** o **Abrir de todos modos** |
| Linux | `worshipflow-linux.tar.gz` | Se abre desde la terminal, con `./worshipflow` |

- Conviene dejar el archivo en un lugar fijo, por ejemplo el escritorio. Una versión nueva se pone en su lugar: las
  canciones están aparte, y quedan.
- Las canciones que ya estén en el navegador se pasan una vez, con **Guardar una copia de todo**.
- Los arma GitHub con `[compu]` en el mensaje de un cambio. Están en la página de esa corrida, abajo, en **Artifacts**.

### La clave del instalador

Android deja poner una versión encima de otra, sin borrar nada, solo si las dos se firmaron con la misma
clave. Se guarda como las del paso 3, en un secreto que se llama `ANDROID_KEY`, y también en algún lugar
propio y seguro: GitHub no la vuelve a mostrar. Si se pierde, para poner la próxima versión hay que
desinstalar, y se borran las canciones de ese equipo. No la compartas: quien la tenga puede hacer un
instalador que Android tome por este.

Se hace una sola vez, en una computadora con Java. Lo que va en el secreto es todo lo que muestra la última
línea:

```sh
keytool -genkeypair -keystore worshipflow.p12 -storetype PKCS12 -storepass worshipflow \
  -alias worshipflow -keyalg RSA -keysize 3072 -validity 20000 -dname CN=WorshipFlow
base64 -i worshipflow.p12
```

Mientras no esté, GitHub firma cada instalador con una clave de descarte. Alcanza para probar, pero para
poner otro hay que desinstalar el anterior.

## Actualizaciones

Cada equipo guarda la app entera, así anda sin internet. Cuando hay una versión nueva la descarga de
fondo y la usa la próxima vez que se abre. Nunca se actualiza en medio de una canción.
