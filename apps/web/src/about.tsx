import type { ReactNode } from "react";
import { demoSong } from "./song/demo";
import { BackLink } from "./ui/back-link";

const Link = ({ href, children }: { href: string; children: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="font-medium text-ink underline decoration-soft underline-offset-4"
  >
    {children}
  </a>
);

/** Cada versión publicada apunta a su propio código, como pide la AGPL. La pone el despliegue. */
const SOURCE: string | undefined = import.meta.env.VITE_SOURCE_URL;

/** La licencia de LibreTracks pide que su atribución esté a la vista en esta pantalla. */
export function About() {
  const song = demoSong("full");
  return (
    <main className="min-h-dvh bg-ground">
      <div className="screen-pad mx-auto max-w-3xl space-y-8">
        <BackLink />
        <h1 className="text-4xl leading-[1.05] font-bold tracking-[-0.035em] sm:text-5xl">
          Acerca de WorshipFlow
        </h1>
        <section className="max-w-prose space-y-3 text-lg text-soft">
          <p>
            Reproductor de pistas para tocar en vivo, pensado para una iglesia. Es software libre:
            el código es público y cualquiera lo puede usar, revisar y mejorar.
          </p>
          <p>
            Licencia AGPL-3.0 o posterior, sin ninguna garantía.{" "}
            {SOURCE && <Link href={SOURCE}>Ver el código</Link>}
          </p>
        </section>
        <section className="max-w-prose space-y-3 text-lg text-soft">
          <h2 className="text-2xl font-bold tracking-tight text-ink">Basado en LibreTracks</h2>
          <p>
            Based on <Link href="https://github.com/otonielpv/LibreTracks">LibreTracks</Link> by
            Otoniel Pérez Velarde.
          </p>
          <p>
            De ahí salen el análisis de tempo y tono, las reglas de salto y la lectura de letras con
            acordes. WorshipFlow es un proyecto aparte: su autor no lo revisó ni lo respalda.
          </p>
        </section>
        <section className="max-w-prose space-y-3 text-lg text-soft">
          <h2 className="text-2xl font-bold tracking-tight text-ink">La canción de ejemplo</h2>
          <p>
            «{song.title}». {song.credits} Los instrumentos los genera la propia app; no se usa
            ninguna grabación.
          </p>
        </section>
      </div>
    </main>
  );
}
