import { useEffect } from "react";
import { useBuilder } from "../load/use-builder";
import { Working } from "../load/working";
import { NoSong } from "../no-song";
import { type Recording, UNTITLED } from "../song/recording";
import { useSong } from "../song/use-saved";
import { BackLink } from "../ui/back-link";
import { useDraft } from "../ui/use-draft";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { buildSong } from "./build-song";
import { begun, draftOf, keepDraft, NEW, reopened } from "./draft";
import { EditStep } from "./edit-step";
import { PasteStep } from "./paste-step";

const SETLIST = "repertorio/";
const DESK = { draftOf, keepDraft };

interface ScoreScreenProps {
  /** `nueva`, o la que ya se había armado. */
  id: string;
  /** El repertorio en el que va. */
  from: string;
}

/** Armar una canción sin tener las pistas: con la letra y sus acordes, la toca la banda de la app. */
export function ScoreScreen({ id, from }: ScoreScreenProps) {
  const found = useSong(id);
  if (found === undefined) return null;
  if (id !== NEW && !found?.score) return <NoSong />;
  return <Write loaded={found ?? undefined} from={from} />;
}

function Write({ loaded, from }: { loaded: Recording | undefined; from: string }) {
  const id = loaded?.id ?? NEW;
  const setlist = !loaded && from.startsWith(SETLIST) ? from.slice(SETLIST.length) : "";
  const { draft, left, latest, begin, change, discard, forget } = useDraft(id, DESK, () =>
    loaded?.score ? reopened(loaded, loaded.score) : null,
  );
  const { state, start, cancel } = useBuilder(setlist, buildSong);
  const busy = state.step === "building";
  useWakeLock(busy);
  const { leave, back } = useStayPut(busy);
  /** Se la escucha y se la ajusta, y de ahí se vuelve al repertorio. */
  const review = (song: string) => `#ajustar/${song}${from && `/${from}`}`;

  const ready = state.step === "done" ? state.song.id : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está lista.
  useEffect(() => {
    if (!ready) return;
    forget();
    // A la que ya existía se entró desde ahí mismo.
    if (loaded) back(review(ready));
    else leave(review(ready));
  }, [ready]);
  if (ready) return null;

  const link = loaded ? (
    <BackLink href={review(id)}>Volver</BackLink>
  ) : (
    from && <BackLink href={`#${from}`}>Repertorio</BackLink>
  );
  if (state.step === "building") {
    return (
      <Working
        title={draft?.title || UNTITLED}
        doing="La banda la está tocando"
        tracks={state.tracks}
        onCancel={cancel}
        back={link || undefined}
      />
    );
  }
  if (!draft) return <PasteStep onText={(text) => begin(begun(text))} back={link || undefined} />;
  const build = () => {
    // En un iPhone, tocar un botón no termina lo que se está escribiendo.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (latest.current) start(latest.current, loaded);
  };
  return (
    <EditStep
      draft={draft}
      change={change}
      built={loaded !== undefined}
      left={left}
      problem={state.step === "writing" ? state.problem : undefined}
      onBuild={build}
      onDiscard={discard}
      back={link || undefined}
    />
  );
}
