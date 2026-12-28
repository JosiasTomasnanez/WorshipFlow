import { Page, Title } from "./ui/page";

/** Se llegó con la dirección de una canción que en este equipo no está. */
export const NoSong = () => (
  <Page>
    <Title arrived>Esta canción no está en este equipo</Title>
    <p className="max-w-prose text-lg text-soft">
      Puede que la hayan borrado, o que esté cargada en otro equipo. Cada uno guarda las suyas.
    </p>
  </Page>
);
