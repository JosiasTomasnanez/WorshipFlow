import {
  Clock,
  HardDrive,
  Headphones,
  type LucideIcon,
  Piano,
  Scissors,
  WifiOff,
} from "lucide-react";
import { useEffect } from "react";
import { Working } from "../load/working";
import { NoSong } from "../no-song";
import type { Recording } from "../song/recording";
import { wholeOf } from "../song/split";
import { useSong } from "../song/use-saved";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { ON_DESK, shell } from "../ui/shell";
import { useStayPut } from "../ui/use-stay-put";
import { leftText } from "./pace";
import type { Progress } from "./separate";
import { splitter, useSplitting } from "./splitter";

/** Las instalables ya traen lo que hace falta. En la web se baja recién cuando se usa: no todos lo necesitan. */
const PACKED = shell !== null || ON_DESK;
/** El sistema frena a un navegador que no está a la vista. A la app de Android le avisa que hay un trabajo. */
const MEANWHILE = shell
  ? "Mientras tanto podés usar la app, o abrir otra: sigue sola, y se frena mientras tocan."
  : "Mientras tanto podés usar la app: sigue sola, y se frena mientras tocan. No la cierres.";

interface SplitScreenProps {
  id: string;
  /** El repertorio desde el que se vino. */
  from: string;
}

const doing = ({ doing, left }: Progress) =>
  left === null ? doing : `${doing}. ${leftText(left)}.`;

/** Una canción que vino entera, en un solo archivo: se la separa en cuatro pistas. */
export function SplitScreen({ id, from }: SplitScreenProps) {
  const song = useSong(id);
  if (song === undefined) return null;
  return song ? <Split song={song} from={from} /> : <NoSong />;
}

function Split({ song, from }: { song: Recording; from: string }) {
  const { id, title } = song;
  const state = useSplitting(id);
  const { back } = useStayPut(false);
  const review = `#ajustar/${id}${from && `/${from}`}`;

  const done = state?.step === "done";
  // Se llegó de otra forma, y no hay nada para separar.
  const idle = !state && !wholeOf(song);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está lista.
  useEffect(() => {
    if (done) splitter.forget(id);
    if (done || idle) back(review);
  }, [done, idle]);
  if (done || idle) return null;

  const link = <BackLink href={review}>Volver</BackLink>;
  if (state?.step === "waiting" || state?.step === "working") {
    const going = state.step === "working";
    return (
      <Working
        title={title}
        doing={
          !going
            ? "Espera su turno: ahora se separa otra"
            : state.paused
              ? "En pausa: el equipo hace falta para otra cosa"
              : doing(state.stage)
        }
        tracks={[]}
        part={going ? state.stage.part : 0}
        onCancel={() => splitter.cancel(id)}
        back={link}
        note={MEANWHILE}
      />
    );
  }
  return (
    <Page back={link}>
      <Title>Separar los instrumentos</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft">
        {`«${title}» queda en cuatro pistas: voz, batería, bajo y lo demás. Así pueden callar lo que tocan o cantan ustedes.`}
      </p>
      {state?.step === "failed" && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          {state.problem}
        </p>
      )}
      <Button main icon={Scissors} onClick={() => splitter.add(song)} className="self-start">
        Separarla
      </Button>
      <ul className={`grid gap-4 text-[0.9375rem] leading-snug text-soft ${PANEL}`}>
        <Fact icon={Clock}>{`Lleva varios minutos, según el equipo. ${MEANWHILE}`}</Fact>
        <Fact icon={Headphones}>
          Para saber cómo quedó, escuchala con auriculares o en la consola: el parlante de un celu
          casi no reproduce los graves, y el bajo parece que no estuviera.
        </Fact>
        <Fact icon={Piano}>
          Sirve para acompañar, pero no suena como las pistas de estudio: en cada una queda algo de
          las otras. El piano y las guitarras van juntos, en «Lo demás».
        </Fact>
        <Fact icon={HardDrive}>
          La letra, los acordes y lo que ya acomodaste quedan como están. Con las cuatro prendidas
          suena igual que antes.
        </Fact>
        <Fact icon={WifiOff}>
          {PACKED
            ? "Se hace en este equipo, sin internet. La canción no se sube a ningún lado."
            : "Se hace en este equipo: la canción no se sube a ningún lado. La primera vez se bajan 10 MB, y después anda sin internet."}
        </Fact>
      </ul>
      <p className="max-w-prose text-sm text-soft">
        La grabación sigue siendo de quien la hizo. Separarla no da permiso para tocarla en público
        o transmitirla.
      </p>
    </Page>
  );
}

const Fact = ({ icon: Icon, children }: { icon: LucideIcon; children: string }) => (
  <li className="flex gap-3">
    <Icon aria-hidden className="size-5 shrink-0 text-ink" />
    {children}
  </li>
);
