import { Clock, HardDrive, type LucideIcon, Piano, Scissors, WifiOff } from "lucide-react";
import { useEffect } from "react";
import { useBuilder } from "../load/use-builder";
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
import { useWakeLock } from "../ui/use-wake-lock";
import { separate } from "./separate";

/** Las instalables ya traen lo que hace falta. En la web se baja recién cuando se usa: no todos lo necesitan. */
const PACKED = shell !== null || ON_DESK;

interface SplitScreenProps {
  id: string;
  /** El repertorio desde el que se vino. */
  from: string;
}

/** Una canción que vino entera, en un solo archivo: se la separa en cuatro pistas. */
export function SplitScreen({ id, from }: SplitScreenProps) {
  const song = useSong(id);
  if (song === undefined) return null;
  return song ? <Split song={song} from={from} /> : <NoSong />;
}

function Split({ song, from }: { song: Recording; from: string }) {
  const { state, start, cancel } = useBuilder("", separate);
  const busy = state.step === "building";
  useWakeLock(busy);
  const { back } = useStayPut(busy);
  const review = `#ajustar/${song.id}${from && `/${from}`}`;

  const done = state.step === "done";
  // Se llegó de otra forma, y no hay nada para separar.
  const idle = state.step === "writing" && !wholeOf(song);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está lista.
  useEffect(() => {
    if (done || idle) back(review);
  }, [done, idle]);
  if (done || idle) return null;

  const link = <BackLink href={review}>Volver</BackLink>;
  if (state.step === "building") {
    return (
      <Working
        title={song.title}
        doing={state.stage?.doing ?? "Preparando la canción"}
        tracks={state.tracks}
        part={state.stage?.part ?? 0}
        onCancel={cancel}
        back={link}
      />
    );
  }
  return (
    <Page back={link}>
      <Title>Separar los instrumentos</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft">
        {`«${song.title}» queda en cuatro pistas: voz, batería, bajo y lo demás. Así pueden callar lo que tocan o cantan ustedes.`}
      </p>
      {state.step === "writing" && state.problem && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          {state.problem}
        </p>
      )}
      <Button main icon={Scissors} onClick={() => start(song)} className="self-start">
        Separarla
      </Button>
      <ul className={`grid gap-4 text-[0.9375rem] leading-snug text-soft ${PANEL}`}>
        <Fact icon={Clock}>
          Lleva varios minutos, según el equipo. Dejá la app a la vista hasta que termine.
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
            : "Se hace en este equipo: la canción no se sube a ningún lado. La primera vez se bajan 20 MB, y después anda sin internet."}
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
