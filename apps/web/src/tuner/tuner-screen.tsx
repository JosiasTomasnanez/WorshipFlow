import { savedNotation } from "../song/chords";
import { Page, Title } from "../ui/page";
import { useWakeLock } from "../ui/use-wake-lock";
import { Tuner } from "./tuner";

export function TunerScreen() {
  useWakeLock(true);
  return (
    <Page>
      <Title arrived>Afinador</Title>
      <p className="-mt-2 text-lg text-soft text-pretty">
        Con el micrófono de este equipo. De a una cuerda, y sin nadie más tocando cerca.
      </p>
      <Tuner notation={savedNotation()} />
    </Page>
  );
}
