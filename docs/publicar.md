# Publicar la app

La app se publica sola: cuando un cambio llega a `main` y pasa todas las pruebas, GitHub la sube a
Cloudflare. Hay que conectar las dos cuentas una sola vez. Se puede hacer desde el celular y es
gratis; no pide tarjeta.

## 1. Crear la cuenta

1. Entrá a <https://dash.cloudflare.com/sign-up> y creá la cuenta. Confirmá el correo.
2. En el menú, abrí **Workers & Pages**. La primera vez te pide elegir un nombre: va a ser parte de
   la dirección de la app, por ejemplo `worshipflow.elnombre.workers.dev`. No pongas nada que no
   quieras que se vea.
3. En esa misma pantalla figura el **Account ID**. Copialo: hace falta en el paso 3.

## 2. Crear la clave

1. Entrá a <https://dash.cloudflare.com/profile/api-tokens> y tocá **Create Token**.
2. Buscá la plantilla **Edit Cloudflare Workers** y tocá **Use template**.
3. En **Account Resources** elegí tu cuenta. En **Zone Resources** elegí **All zones**.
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

En la pestaña **Actions**, abrí la última corrida de `main` y tocá **Re-run all jobs**. A los diez
minutos la app queda publicada. La dirección aparece al final del paso **Publicar**.

## Actualizaciones

Cada equipo guarda la app entera, así anda sin internet. Cuando hay una versión nueva la descarga de
fondo y la usa la próxima vez que se abre. Nunca se actualiza en medio de una canción.
