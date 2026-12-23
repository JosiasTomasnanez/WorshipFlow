/**
 * Solo para probar: elige una canción como si la hubieran buscado en el explorador de archivos. El de un
 * iPhone simulado no siempre se deja manejar, y lo que más importa es que Safari la cargue y la toque.
 */
async function choose() {
  if (location.hash !== "#cargar") return;
  const song = await (await fetch("/cancion.zip")).blob();
  const files = new DataTransfer();
  files.items.add(new File([song], "Firme - Grupo de Prueba - D - 120bpm.zip"));
  const look = setInterval(() => {
    const field = document.querySelector('input[type="file"]');
    if (!field) return;
    clearInterval(look);
    field.files = files.files;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }, 200);
}
choose();
