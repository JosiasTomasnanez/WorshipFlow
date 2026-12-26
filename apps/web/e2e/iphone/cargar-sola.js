/**
 * Solo para probar: elige una canción como si la hubieran buscado en el explorador de archivos. El de un
 * iPhone simulado no siempre se deja manejar, y lo que más importa es que Safari la cargue y la toque.
 */
async function choose() {
  if (location.hash !== "#cargar") return;
  const [address, name] =
    location.search === "?entera"
      ? ["/entera.wav", "Firme.wav"]
      : ["/cancion.zip", "Firme - Grupo de Prueba - D - 120bpm.zip"];
  const song = await (await fetch(address)).blob();
  const files = new DataTransfer();
  files.items.add(new File([song], name));
  const look = setInterval(() => {
    const field = document.querySelector('input[type="file"]');
    if (!field) return;
    clearInterval(look);
    field.files = files.files;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  }, 200);
}
choose();
