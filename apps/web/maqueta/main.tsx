import { createRoot } from "react-dom/client";
import { LiveScreen } from "../src/live/live-screen";
import type { LoadDeck } from "../src/live/use-stage";
import { demoSong, type Song } from "../src/song/demo";
import { InlinePlayer } from "./inline-player";
import "../src/styles.css";

/** Un archivo por grupo: con los 16 instrumentos sueltos la descarga sería larga para un celu. */
const GROUPS = ["drums", "bass", "guitar", "keys", "strings", "voices"];

const song: Song = {
  ...demoSong("full"),
  stems: GROUPS.map((kind) => ({ id: kind, name: kind, kind })),
};

const load: LoadDeck = async (context, { timeline, stems }, onProgress) => {
  let received = 0;
  const files = await Promise.all(
    stems.map(async ({ id }) => {
      const response = await fetch(`./audio/${id}.mp3`);
      if (!response.ok || !response.body) throw new Error(`no se pudo descargar ${id}`);
      const chunks: Uint8Array[] = [];
      const reader = response.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        chunks.push(part.value);
        received += part.value.length;
        onProgress(`Descargando, ${(received / 1e6).toFixed(1).replace(".", ",")} MB`);
      }
      return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
    }),
  );
  onProgress("Preparando");
  return InlinePlayer.open(context, timeline, files);
};

createRoot(document.getElementById("root") as HTMLElement).render(
  <LiveScreen song={song} load={load} note="Es una muestra" />,
);
