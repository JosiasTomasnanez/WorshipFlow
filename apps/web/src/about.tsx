import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";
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
export const SOURCE: string | undefined = import.meta.env.VITE_SOURCE_URL;

/** Un texto largo que viene con la app, y que se trae recién cuando alguien lo abre. */
export function LongText({ title, file }: { title: string; file: string }) {
  const [text, setText] = useState<string | null>(null);
  const load = async () => {
    try {
      const response = await fetch(file);
      if (!response.ok) throw new Error(response.statusText);
      setText(await response.text());
    } catch {
      setText("No se pudo abrir. Conectate a internet y probá de nuevo.");
    }
  };
  return (
    <details
      onToggle={(event) => event.currentTarget.open && void load()}
      className="group rounded-2xl bg-raised"
    >
      <summary className="flex min-h-13 list-none items-center justify-between gap-3 px-4 py-3 font-medium text-ink [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown aria-hidden className="size-5 shrink-0 text-soft group-open:rotate-180" />
      </summary>
      <pre className="max-h-[60dvh] overflow-y-auto px-4 pb-4 font-sans text-sm leading-snug break-words whitespace-pre-wrap select-text">
        {text ?? "Abriendo"}
      </pre>
    </details>
  );
}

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
            Copyright © 2026 de quienes participan en WorshipFlow. Se entrega sin ninguna garantía.
            Lo podés copiar, cambiar y compartir, siempre con su código y con la misma licencia: la
            AGPL, versión 3 o posterior. {SOURCE && <Link href={SOURCE}>Ver el código</Link>}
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
            {`«${song.title}». ${song.credits} Los instrumentos los genera la propia app; no se usa ninguna grabación.`}
          </p>
        </section>
        <section className="space-y-3 text-lg text-soft">
          <h2 className="text-2xl font-bold tracking-tight text-ink">Licencias</h2>
          <p className="max-w-prose">
            La app lleva adentro piezas de otros proyectos libres, entre ellos Symphonia, flacenc,
            React, Lucide y las tipografías Geist. Los instrumentos con los que arma una canción a
            partir de sus acordes son de MuseScore General HQ.
          </p>
          <LongText title="La de WorshipFlow (AGPL)" file="/agpl.txt" />
          <LongText title="Las de todas las piezas" file="/licencias.txt" />
        </section>
      </div>
    </main>
  );
}
