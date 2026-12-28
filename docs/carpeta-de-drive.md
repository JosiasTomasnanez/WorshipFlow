# Traer las canciones de Google Drive

Hay dos maneras. La primera alcanza para casi todos, y no hay nada que preparar.

## Elegirlas desde la app

Sirve para cualquiera que pueda ver la carpeta en su Drive. En **Cargar una canción**, tocá **De una carpeta de Drive**:

- **En un celu Android:** tocá **Elegir en Drive**. En la ventana que se abre, tocá las tres rayitas, elegí Drive y entrá
  a la carpeta. Mantené apretada la primera canción, tocá las demás y después **Seleccionar**.
- **En un iPhone o un iPad:** tocá **Elegir en Drive** y **Seleccionar archivos**. En **Explorar**, elegí Drive. Tiene que
  estar instalada la app de Drive.
- **En una compu:** abrí la carpeta en <https://drive.google.com>, tocá su nombre y elegí **Descargar**. Baja en uno o
  varios ZIP: elegilos todos juntos en la app, así como vinieron.

Las que ya están en el equipo no se cargan de nuevo: se pueden elegir todas siempre.

## Dejar la carpeta conectada

Es un agregado: la app avisa sola en el inicio cuando hay canciones nuevas, y las trae con un toque. La prepara una sola
persona, una sola vez, y a los demás equipos les llega con una invitación. Es gratis y no pide tarjeta.

Google cambia seguido sus pantallas. Si un nombre no coincide, buscá el más parecido.

### 1. La carpeta

1. En Drive, creá una carpeta y poné adentro los ZIP de las canciones. Puede tener carpetas adentro.
2. Tocá **Compartir** y, en «Acceso general», elegí **Cualquier persona con el enlace**, como lector.
3. Copiá el enlace.

Quien tenga ese enlace puede bajar las canciones. Pasalo solo al equipo, y no lo publiques.

### 2. La llave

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

### 3. Conectarla

1. En la app, entrá a **Cargar una canción**, tocá **De una carpeta de Drive** y después **Conectarla o usar una
   invitación**.
2. Pegá el enlace y la llave, y tocá **Conectar**.
3. Marcá las que quieras y tocá **Traer**.

Para los demás equipos, tocá **Conectar otro equipo**: arma un mensaje con todo, y allá no hay que escribir nada. Ese
mensaje lleva también la llave: mandalo solo a tu equipo.

## Que la app ya traiga la llave

Quien compila la app puede ponerle una, y entonces nadie más tiene que conseguirla: para conectar una carpeta alcanza con
su enlace. En GitHub, en **Settings → Secrets and variables → Actions**, se la guarda como `DRIVE_KEY`. Para compilar en una
compu, va en la variable `VITE_DRIVE_KEY`. Nunca en un archivo del repositorio.

Queda adentro de la app, y alguien con maña la puede sacar de ahí: por eso tiene que servir solo para Google Drive API, que
sin permiso de nadie solo lee lo que ya es público. Google le pone un tope de pedidos por día a cada llave: si la usan muchas
iglesias, conviene mirarlo en la consola.

## Qué conviene saber

- Para tocar no hace falta internet: lo que se trajo queda en cada equipo.
- La app solo lee. Lo que se ajusta en un equipo no vuelve a Drive. Para que los demás la reciban ya ajustada, en esa
  canción tocá **Llevarla a otro equipo**, guardá el archivo y subilo a la carpeta en lugar del original.
- Si muchos equipos bajan lo mismo el mismo día, Google puede frenar las descargas por unas horas. La app lo dice.
