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
solamente en el paso 3.

## 3. Guardarlas en GitHub

En el repositorio, abrí **Settings**, **Secrets and variables**, **Actions**. En el celular quizás
tengas que pedir el sitio de escritorio en el navegador. Con **New repository secret** agregá estos
dos:

| Nombre                  | Valor                  |
| ----------------------- | ---------------------- |
| `CLOUDFLARE_API_TOKEN`  | La clave del paso 2    |
| `CLOUDFLARE_ACCOUNT_ID` | El Account ID del paso 1 |

## 4. Hacer público el repositorio

La licencia pide que quien use la app pueda ver el código. En **Settings**, **General**, al final de
la página, **Change visibility**.

## 5. Publicar

Se publica solo cuando llega un cambio a `main`. Si `main` ya estaba al día, abrí la pestaña
**Actions**, entrá a la última corrida y tocá **Re-run all jobs**. Tarda unos diez minutos. La
dirección aparece al final del paso **Publicar**.

## Actualizaciones

Cada equipo guarda la app entera, así anda sin internet. Cuando hay una versión nueva la descarga de
fondo y la usa la próxima vez que se abre. Nunca se actualiza en medio de una canción.
