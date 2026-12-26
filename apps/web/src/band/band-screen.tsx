import { Page, Title } from "../ui/page";
import { leader } from "./leader";
import { SharePanel } from "./share-panel";

/** Que la banda vea esta pantalla en sus equipos. */
export const BandScreen = () => (
  <Page tone="ready">
    <Title>Banda conectada</Title>
    {leader ? (
      <SharePanel leader={leader} />
    ) : (
      <p className="max-w-prose text-lg text-soft text-pretty">
        Se comparte desde la app de Android, o desde el programa para la compu. Para mirar alcanza
        con cualquier navegador: escaneá el código que muestra el equipo que dirige.
      </p>
    )}
  </Page>
);
