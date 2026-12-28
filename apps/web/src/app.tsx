import { type ComponentType, useEffect, useSyncExternalStore } from "react";
import { About } from "./about";
import { AdjustScreen } from "./adjust/adjust-screen";
import { BandScreen } from "./band/band-screen";
import { FollowScreen } from "./band/follow-screen";
import { BeforeScreen } from "./check/before-screen";
import { CheckScreen } from "./check/check-screen";
import { BackupScreen } from "./copy/backup-screen";
import { PassScreen } from "./copy/pass-screen";
import { Home } from "./home/home";
import { DemoLive } from "./live/demo-live";
import { OutputsScreen } from "./live/outputs-screen";
import { OwnLive } from "./live/own-live";
import { PartsScreen } from "./live/parts-screen";
import { PedalsScreen } from "./live/pedals-screen";
import { RehearsalScreen } from "./live/rehearsal-screen";
import { SetlistLive } from "./live/setlist-live";
import { SignalsScreen } from "./live/signals-screen";
import { FolderScreen, InvitedScreen } from "./load/folder-screen";
import { LoadScreen } from "./load/load-screen";
import { welcome } from "./load/received";
import { MedleyScreen } from "./medley/medley-screen";
import { ScoreScreen } from "./score/score-screen";
import { SetlistScreen } from "./setlist/setlist-screen";
import { SetlistsScreen } from "./setlist/setlists-screen";
import { workshop } from "./song/workshop";
import { SplitScreen } from "./split/split-screen";
import { splitter, useIsSplitting } from "./split/splitter";
import { TunerScreen } from "./tuner/tuner-screen";
import { passage } from "./ui/passage";
import { placeOf } from "./ui/place";
import { useWakeLock } from "./ui/use-wake-lock";
import { VoiceScreen } from "./voice/voice-screen";

interface ScreenProps {
  /** De cuál es. */
  id: string;
  /** A qué pantalla se vuelve al terminar, si no es al inicio. */
  from: string;
}

/** En la dirección van las tres cosas: `#ajustar/1a2b3c4d/repertorio/5e6f7a8b`. */
const SCREENS: Record<string, ComponentType<ScreenProps>> = {
  cargar: LoadScreen,
  carpeta: FolderScreen,
  conectar: InvitedScreen,
  armar: ScoreScreen,
  medley: MedleyScreen,
  separar: SplitScreen,
  tocar: OwnLive,
  ensayar: RehearsalScreen,
  ajustar: AdjustScreen,
  partes: PartsScreen,
  repertorio: SetlistScreen,
  repertorios: SetlistsScreen,
  vivo: SetlistLive,
  banda: BandScreen,
  seguir: FollowScreen,
  antes: BeforeScreen,
  pedales: PedalsScreen,
  salidas: OutputsScreen,
  avisos: SignalsScreen,
  voz: VoiceScreen,
  afinador: TunerScreen,
  copia: BackupScreen,
  pasar: PassScreen,
  prueba: CheckScreen,
  pianista: DemoLive,
  acerca: About,
};

/** La que se está viendo. Durante el paso a otra, la dirección ya dice la que sigue. */
let shown = location.hash;
/** La última que se pidió. */
let asked = shown;
/** Cuántas se pidieron, y la última que se abrió: los adornos de una pueden terminar después que los de la otra. */
let [turns, opened] = [0, 0];

const subscribe = (listener: () => void) => {
  const change = ({ newURL }: HashChangeEvent) => {
    // La de este aviso, y no la de ahora: si van y vuelven muy rápido, la del medio también se abre. Así, de lo
    // que había quedado a medias en la primera no queda nada.
    const [before, after] = [asked, new URL(newURL).hash];
    asked = after;
    const turn = ++turns;
    passage(placeOf(before), placeOf(after), () => {
      if (turn < opened) return;
      opened = turn;
      shown = after;
      listener();
    });
  };
  addEventListener("hashchange", change);
  return () => removeEventListener("hashchange", change);
};

export function App() {
  const hash = useSyncExternalStore(subscribe, () => shown);
  const { screen, id, from } = placeOf(hash);
  const Screen = SCREENS[screen] ?? Home;
  // Puede haber quedado algo por la mitad la última vez.
  useEffect(workshop.refresh, []);
  useEffect(() => splitter.resume(), []);
  // Con la pantalla apagada, un navegador no sigue.
  useWakeLock(useIsSplitting());
  // La pudieron abrir desde otra app, con una canción para cargar.
  useEffect(welcome, []);
  // Con otra canción u otro repertorio es otra pantalla: de la anterior no puede quedar nada.
  return <Screen key={hash} id={id} from={from} />;
}
