import { type ComponentType, useEffect, useSyncExternalStore } from "react";
import { About } from "./about";
import { AdjustScreen } from "./adjust/adjust-screen";
import { BandScreen } from "./band/band-screen";
import { BeforeScreen } from "./check/before-screen";
import { CheckScreen } from "./check/check-screen";
import { BackupScreen } from "./copy/backup-screen";
import { Home } from "./home/home";
import { DemoLive } from "./live/demo-live";
import { OutputsScreen } from "./live/outputs-screen";
import { OwnLive } from "./live/own-live";
import { PartsScreen } from "./live/parts-screen";
import { PedalsScreen } from "./live/pedals-screen";
import { RehearsalScreen } from "./live/rehearsal-screen";
import { SetlistLive } from "./live/setlist-live";
import { FolderScreen, InvitedScreen } from "./load/folder-screen";
import { LoadScreen } from "./load/load-screen";
import { welcome } from "./load/received";
import { MedleyScreen } from "./medley/medley-screen";
import { ScoreScreen } from "./score/score-screen";
import { SetlistScreen } from "./setlist/setlist-screen";
import { SetlistsScreen } from "./setlist/setlists-screen";
import { workshop } from "./song/workshop";
import { SplitScreen } from "./split/split-screen";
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
  antes: BeforeScreen,
  pedales: PedalsScreen,
  salidas: OutputsScreen,
  voz: VoiceScreen,
  copia: BackupScreen,
  prueba: CheckScreen,
  pianista: DemoLive,
  acerca: About,
};

const subscribe = (listener: () => void) => {
  addEventListener("hashchange", listener);
  return () => removeEventListener("hashchange", listener);
};

export function App() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [name = "", id = "", ...from] = hash.slice(1).split("/");
  const Screen = SCREENS[name] ?? Home;
  // Puede haber quedado algo por la mitad la última vez.
  useEffect(workshop.refresh, []);
  // La pudieron abrir desde otra app, con una canción para cargar.
  useEffect(welcome, []);
  // Con otra canción u otro repertorio es otra pantalla: de la anterior no puede quedar nada.
  return <Screen key={hash} id={id} from={from.join("/")} />;
}
