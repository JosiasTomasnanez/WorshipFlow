import { createRoot } from "react-dom/client";
import { LiveScreen } from "../src/live/live-screen";
import type { LoadDeck, Loading } from "../src/live/opened";
import { saveArrangements, savedArrangements } from "../src/song/arrangements";
import { demoSong, type Song } from "../src/song/demo";
import { InlinePlayer } from "./inline-player";
import "../src/styles.css";

/** Un archivo por grupo: con los 16 instrumentos sueltos la descarga sería larga para un celu. */
const GROUPS = ["drums", "bass", "guitar", "keys", "strings", "voices"];

const song: Song = {
  ...demoSong("full"),
  stems: GROUPS.map((kind) => ({ id: kind, name: kind, kind })),
};

async function download({ stems }: Song, onProgress: (progress: Loading) => void) {
  const sizes: number[] = [];
  let received = 0;
  return Promise.all(
    stems.map(async ({ id }) => {
      const response = await fetch(`./audio/${id}.mp3`);
      if (!response.ok || !response.body) throw new Error(`no se pudo descargar ${id}`);
      sizes.push(Number(response.headers.get("content-length")));
      const chunks: Uint8Array[] = [];
      const reader = response.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        chunks.push(part.value);
        received += part.value.length;
        const total =
          sizes.length === stems.length ? sizes.reduce((sum, size) => sum + size, 0) : 0;
        onProgress({
          text: `Descargando, ${(received / 1e6).toFixed(1).replace(".", ",")} MB`,
          ...(total > 0 && { done: Math.min(1, received / total) }),
        });
      }
      return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
    }),
  );
}

/** Se bajan una sola vez. Con otro orden la canción se abre de nuevo, pero los archivos son los mismos. */
let files: Promise<Uint8Array[]> | null = null;

const load: LoadDeck = async (context, song, { onProgress }) => {
  files ??= download(song, onProgress);
  try {
    const stems = await files;
    onProgress({ text: "Preparando", done: 1 });
    return await InlinePlayer.open(context, song.timeline, stems);
  } catch (error) {
    files = null;
    throw error;
  }
};

createRoot(document.getElementById("root") as HTMLElement).render(
  <LiveScreen
    song={song}
    saved={savedArrangements(song)}
    save={(change) => saveArrangements(song, change(savedArrangements(song)))}
    load={load}
    remedy="Al volver a cargar la canción se arregla."
  />,
);
