import { cpSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { preview } from "vite";

const WEB = path.join(import.meta.dirname, "..");

/** Publica una copia de la app, para poder cambiarla sin tocar la que usan las demás pruebas. */
export async function publish(folder: string) {
  cpSync(path.join(WEB, "dist"), folder, { recursive: true });
  const { close, resolvedUrls } = await preview({
    root: WEB,
    build: { outDir: folder },
    // Si está ocupado, usa el que sigue.
    preview: { port: 4174 },
    logLevel: "silent",
  });

  const edit = (file: string, change: (text: string) => string) => {
    const full = path.join(folder, file);
    writeFileSync(full, change(readFileSync(full, "utf8")));
  };

  return {
    url: resolvedUrls?.local[0] as string,
    stop: close,
    /** Sale otra versión. Como siempre que cambia el código, el archivo de antes ya no está. */
    renew(title: string) {
      const assets = path.join(folder, "assets");
      const before = readdirSync(assets).find((name) => /^index-.*\.js$/.test(name)) as string;
      const after = "index-nuevo.js";
      renameSync(path.join(assets, before), path.join(assets, after));
      edit("index.html", (text) =>
        text.replace(before, after).replace(/<title>.*?</, `<title>${title}<`),
      );
      edit("sw.js", (text) =>
        text.replace(before, after).replace(/VERSION = ".*?"/, 'VERSION = "nueva"'),
      );
    },
  };
}
