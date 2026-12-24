import { useEffect, useMemo, useRef, useState } from "react";
import { change, freshMix, type Mix } from "../live/mix";
import { openTracks } from "../live/own-song";
import { useStage } from "../live/use-stage";
import type { Song } from "../song/demo";
import { barAt } from "../song/grid";
import { cutShort, type Recording, type Track, toSong } from "../song/recording";
import { useFrame } from "../ui/use-frame";

export type Listen = ReturnType<typeof useListen>;

/** Qué se oye: todo con el click, la banda sin él para marcarle el pulso, la voz guía sola, o una pista. */
type Hearing = "all" | "band" | "voice" | { track: string };

/** Lo que se deja antes y después de una frase, en segundos: si no, parece cortada. */
const AIR = 0.15;

/**
 * Las pistas que hay que abrir. La voz guía va siempre, aunque para tocar esté apagada: hace falta para
 * nombrar las partes. Y la que se quiera oír sola, sea la que sea.
 */
const needed = (tracks: readonly Track[], hearing: Hearing) =>
  tracks.map((track) => {
    const alone = typeof hearing === "object" && hearing.track === track.id;
    if (!alone && track.kind !== "guide") return track;
    // El click que trae la canción no se puede oír en la mezcla: ahí va el de la app.
    return { ...track, on: true, kind: track.kind === "click" ? "other" : track.kind };
  });

/** Con qué se la escucha como va a ir. Una pista o la voz pueden tener algo que quedó afuera. */
const asPlayed = (hearing: Hearing) => hearing === "all" || hearing === "band";

/** Los archivos enteros, también lo que después no se toca: la cuenta del principio y lo que sobra. */
function everything(recording: Recording, tracks: readonly Track[], hearing: Hearing): Song {
  const { tempo, sound, ends } = recording;
  const first = barAt(tempo, 0);
  // Si la terminaron antes, así se oye cómo quedó ese final.
  const short = asPlayed(hearing) && cutShort(recording);
  const after = short ? recording.first + recording.bars : barAt(tempo, sound.fades) + 1;
  return toSong({
    ...recording,
    tracks,
    first,
    bars: after - first,
    pickup: 0,
    ends: short ? ends : undefined,
    parts: [{ bar: 0, name: "Entera", kind: "interlude", early: 0 }],
    lines: [],
    chords: [],
    wave: [],
  });
}

function mixFor(song: Song, tracks: readonly Track[], hearing: Hearing): Mix {
  const guides = tracks.filter(({ kind }) => kind === "guide");
  const mute = (mix: Mix, ...ids: string[]) =>
    ids.reduce((quiet, id) => change(quiet, id, { muted: true }), mix);
  const fresh = freshMix(song);
  if (hearing === "all") {
    return mute(fresh, ...guides.filter(({ on }) => !on).map(({ id }) => `stem:${id}`));
  }
  const clickless = mute(fresh, "click");
  // Marcando el pulso, la cuenta de la voz guía ayuda.
  if (hearing === "band") return clickless;
  if (hearing === "voice") return change(clickless, "guide", { solo: true });
  // El solo de otra no calla a la guía.
  const others = guides.filter(({ id }) => id !== hearing.track);
  const quiet = mute(clickless, ...others.map(({ id }) => `stem:${id}`));
  return change(quiet, `stem:${hearing.track}`, { solo: true });
}

/**
 * Escuchar la canción mientras se la corrige. Si cambia algo que se oye, se vuelve a abrir y sigue por donde
 * iba: así se nota enseguida si quedó mejor.
 */
export function useListen(recording: Recording) {
  const { tempo, sound, sampleRate, ends, first, bars } = recording;
  const [hearing, setHearing] = useState<Hearing>("all");
  const tracks = useMemo(() => needed(recording.tracks, hearing), [recording.tracks, hearing]);
  const files = tracks.flatMap(({ on, file, kind }) => (on ? `${file} ${kind}` : [])).join();
  const ending = asPlayed(hearing) && cutShort(recording) && [first + bars, ends?.slowly];
  // El nombre, el tono o la letra no se oyen: por ellos no se corta.
  const same = JSON.stringify([files, tempo, sound, ending]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: alcanza con mirar lo que se oye.
  const song = useMemo(() => everything(recording, tracks, hearing), [same]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa qué archivos son.
  const load = useMemo(() => openTracks({ tracks }), [files]);
  const mix = useMemo(
    () => mixFor(song, recording.tracks, hearing),
    [song, recording.tracks, hearing],
  );
  const { stage, loading, problem, open } = useStage(song, load, { fixed: mix });
  /** Lo que se pidió escuchar, y qué botón lo pidió. Puede estar abriéndose. */
  const [asked, setAsked] = useState<{ name: string } | null>(null);
  const on = asked !== null;
  const base = (song.timeline.cuts[0]?.from ?? 0) / sampleRate;
  /** Por dónde va, en segundos de los archivos: lo único que no cambia al corregir el tempo. */
  const at = useRef(sound.start);
  /** Hasta dónde se quiere oír, si es solo un pedacito. */
  const until = useRef(Number.POSITIVE_INFINITY);
  const started = useRef(false);

  // Va después de que la mezcla ya es la nueva: si no, por un instante se oiría otra cosa.
  useEffect(() => {
    if (!stage || !asked) return;
    started.current = false;
    stage.listen(Math.max(0, Math.round((at.current - base) * sampleRate)));
  }, [stage, asked, base, sampleRate]);
  useEffect(() => {
    if (problem) setAsked(null);
  }, [problem]);

  const stop = () => {
    stage?.stopNow();
    setAsked(null);
  };
  /** La próxima vez, desde el principio. */
  const rewind = () => {
    if (on) stop();
    at.current = sound.start;
  };
  /** Tiene que salir de un toque: si no, el navegador no deja que suene. */
  const play = (what: Hearing, name: string, from: number, to = Number.POSITIVE_INFINITY) => {
    at.current = Math.max(base, from);
    until.current = to;
    setHearing(what);
    open();
    setAsked({ name });
  };

  useFrame(() => {
    if (!stage || !on) return;
    const { mode, asleep } = stage.view();
    if (mode === "playing") {
      started.current = true;
      at.current = base + stage.position() / sampleRate;
      if (at.current >= until.current) stop();
    } else if (started.current && !asleep) {
      // Llegó al final.
      rewind();
    }
  });

  return {
    /** Mientras suena, o cuando ya está por sonar. */
    stage: on ? stage : null,
    on,
    playing: asked?.name ?? null,
    loading: on && !stage ? (loading?.text ?? "Cargando") : null,
    problem,
    seconds: () => at.current,
    from: (seconds: number, name = "") => play("all", name, seconds),
    /** Sin click, para marcarle el pulso. */
    band: (seconds: number) => play("band", "pulso", seconds),
    say: ({ start, end }: { start: number; end: number }, name: string) =>
      play("voice", name, start - AIR, end + AIR),
    alone: (track: string, seconds: number, name: string) => play({ track }, name, seconds),
    stop,
    rewind,
  };
}
