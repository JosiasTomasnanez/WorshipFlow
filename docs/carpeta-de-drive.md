# Una carpeta de Drive para todos los equipos

Las canciones se ponen en una carpeta de Google Drive, y cada equipo trae las que le faltan con un toque. La
prepara una sola persona, una sola vez. Es gratis y no pide tarjeta.

Google cambia seguido sus pantallas. Si un nombre no coincide, buscá el más parecido.

## 1. La carpeta

1. En Drive, creá una carpeta y poné adentro los ZIP de las canciones. Puede tener carpetas adentro.
2. Tocá **Compartir** y, en «Acceso general», elegí **Cualquier persona con el enlace**, como lector.
3. Copiá el enlace.

Quien tenga ese enlace puede bajar las canciones. Pasalo solo al equipo, y no lo publiques.

## 2. La llave

Google pide una llave para saber qué programa le pregunta. No da acceso a la cuenta ni a otros archivos: sirve
solo para leer lo que ya está compartido. Es más cómodo desde una compu.

1. Entrá a <https://console.cloud.google.com> con una cuenta de Google y creá un proyecto. El nombre es lo de menos.
2. Buscá **Google Drive API** y tocá **Habilitar**.
3. En **Credenciales**, tocá **Crear credenciales** y elegí **Clave de API**.
4. En las restricciones de esa clave, dejá que sirva solo para **Google Drive API**. Las de sitios web dejalas
   sin poner: la app no dice desde dónde pregunta.
5. Copiá la clave.

No la mandes por un chat público ni la pongas en un archivo del repositorio. Si se te escapa, borrala en esa misma
pantalla y creá otra.

## 3. Conectarla

1. En la app, entrá a **Cargar una canción** y tocá **De una carpeta de Drive**.
2. Pegá el enlace y la llave, y tocá **Conectar**.
3. Marcá las que quieras y tocá **Traer**.

Para los demás equipos, tocá **Conectar otro equipo**: arma un mensaje con todo, y allá no hay que escribir nada. Ese
mensaje lleva también la llave: mandalo solo a tu equipo.

## Qué conviene saber

- Para tocar no hace falta internet: lo que se trajo queda en cada equipo.
- La app solo lee. Lo que se ajusta en un equipo no vuelve a Drive. Para que los demás la reciban ya ajustada, en esa
  canción tocá **Llevarla a otro equipo**, guardá el archivo y subilo a la carpeta en lugar del original.
- Si muchos equipos bajan lo mismo el mismo día, Google puede frenar las descargas por unas horas. La app lo dice.
