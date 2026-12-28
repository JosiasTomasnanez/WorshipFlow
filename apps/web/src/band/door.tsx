import { MicVocal, Projector } from "lucide-react";
import { type FormEvent, useState } from "react";
import { TextBox } from "../setlist/text-box";
import { Button } from "../ui/button";
import { Page, Title } from "../ui/page";
import { fillScreen, keepScreen, type Screen } from "./projection";
import { LONGEST_NAME } from "./wire";

interface DoorProps {
  /** Con cuál entró la última vez. */
  name: string;
  /** El código que vino en el link. */
  code: string;
  /** Por qué salió, si ya estaba adentro. */
  out: "refused" | "moved" | undefined;
  onEnter: (name: string, code: string) => void;
}

/** Las que son solo la letra, en grande. Así las ve quien dirige, si no les pusieron otro nombre. */
const BIG = [
  { screen: "lyrics", icon: Projector, name: "Letra para la gente" },
  { screen: "choir", icon: MicVocal, name: "Letra para los coristas" },
] as const satisfies { screen: Screen; icon: unknown; name: string }[];

const isCode = (text: string) => /^\d{4}$/.test(text);

/**
 * Lo primero que ve quien abre el link. Se entra siempre con un toque, aunque ya esté todo puesto: sin él, el
 * navegador no deja que la pantalla quede encendida.
 */
export function Door(props: DoorProps) {
  const { out, onEnter } = props;
  const [name, setName] = useState(props.name);
  const [code, setCode] = useState(out === "refused" ? "" : props.code);
  // Si vino en el link no se muestra: es una cosa menos para mirar.
  const [asked] = useState(!isCode(code));
  const own = BIG.some((one) => one.name === name.trim()) ? "" : name.trim();
  const enter = (event: FormEvent) => {
    event.preventDefault();
    if (!isCode(code)) return;
    keepScreen("band");
    onEnter(own, code);
  };
  return (
    <Page back={null} tone="ready">
      <Title>Banda conectada</Title>
      <p className="max-w-prose text-lg text-soft text-pretty">
        Vas a ver la letra, los acordes y la parte que viene, al mismo tiempo que el equipo que
        dirige.
      </p>
      <form onSubmit={enter} className="grid max-w-md gap-5">
        {out && (
          <p role="alert" data-tone="careful" className="text-lg text-bright text-pretty">
            {out === "refused"
              ? "Ese código no es, o lo cambiaron. Fijate cuál muestra ahora el equipo que dirige."
              : "Lo abriste en otra pestaña. Para seguir en esta, tocá «Entrar»."}
          </p>
        )}
        {asked && (
          <label className="block text-[0.9375rem] text-soft">
            El código que muestra el equipo que dirige
            <input
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="go"
              placeholder="0000"
              maxLength={4}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              className="mt-2 block h-16 w-full rounded-xl bg-deep px-4 font-mono text-3xl font-semibold tracking-[0.3em] text-ink inset-ring inset-ring-line select-text placeholder:text-soft/40"
            />
          </label>
        )}
        <TextBox
          label="Tu nombre, para que sepan quién está"
          value={name}
          placeholder="Opcional"
          longest={LONGEST_NAME}
          onChange={setName}
        />
        <Button main type="submit" disabled={!isCode(code)}>
          Entrar
        </Button>
        <div className="grid gap-3 pt-2">
          <p className="text-[0.9375rem] text-soft">En una tele o en un proyector:</p>
          {BIG.map(({ screen, icon, name }) => (
            <Button
              key={screen}
              icon={icon}
              disabled={!isCode(code)}
              onClick={() => {
                keepScreen(screen);
                fillScreen(true);
                onEnter(own || name, code);
              }}
            >
              {name}
            </Button>
          ))}
        </div>
      </form>
      <p className="max-w-prose text-soft text-pretty">
        El sonido sale del otro equipo. Acá solo se mira, y la pantalla queda encendida.
      </p>
    </Page>
  );
}
