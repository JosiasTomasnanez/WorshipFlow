import { describe, expect, it } from "vitest";
import { readTags } from "./tags";

const ascii = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
const utf8 = (text: string) => new TextEncoder().encode(text);
const big = (value: number, length = 4) =>
  Uint8Array.from({ length }, (_, at) => (value / 256 ** (length - 1 - at)) & 0xff);
const little = (value: number) => big(value).toReversed();
const synced = (value: number) =>
  Uint8Array.from({ length: 4 }, (_, at) => (value >> (7 * (3 - at))) & 0x7f);
const join = (...parts: (Uint8Array | number[])[]) =>
  new Uint8Array(parts.flatMap((part) => [...part]));
const wide = (text: string) =>
  join(
    [0xff, 0xfe],
    [...text].flatMap((letter) => [letter.charCodeAt(0) & 0xff, letter.charCodeAt(0) >> 8]),
  );
const file = (...parts: (Uint8Array | number[])[]) => new Blob([join(...parts)]);

const TITLE = "Cuán grande es Él";
const ARTIST = "Coro Ñandú";
const BOTH = { title: TITLE, artist: ARTIST };
const NONE = { title: "", artist: "" };
/** Sonido cualquiera, para que haya algo después. */
const SOUND = new Uint8Array(500).fill(0x55);

const mp3 = (version: number, flags: number, ...frames: Uint8Array[]) => {
  const all = join(...frames, new Uint8Array(20));
  return file(ascii("ID3"), [version, 0, flags], synced(all.length), all, SOUND);
};
const frame = (name: string, value: Uint8Array, size = big(value.length)) =>
  join(ascii(name), size, name.length === 3 ? [] : [0, 0], value);

const box = (name: string, ...inside: Uint8Array[]): Uint8Array => {
  const all = join(...inside);
  return join(big(all.length + 8), ascii(name), all);
};
const m4a = (name: string, value: string) => box(name, box("data", big(1), big(0), utf8(value)));

describe("lo que un archivo dice adentro", () => {
  it("un MP3, en las tres maneras de anotarlo", async () => {
    const cover = join([0], new Uint8Array(3000).fill(7));
    expect(
      await readTags(
        mp3(
          3,
          0,
          frame("APIC", cover),
          frame("TIT2", join([1], wide(TITLE))),
          frame("TPE1", join([0], ascii(ARTIST))),
        ),
      ),
    ).toEqual(BOTH);
    const four = (name: string, value: Uint8Array) => frame(name, value, synced(value.length));
    expect(
      await readTags(
        mp3(
          4,
          0,
          four("APIC", cover),
          four("TIT2", join([3], utf8(TITLE), [0])),
          four("TPE1", join([3], utf8(ARTIST))),
        ),
      ),
    ).toEqual(BOTH);
    const two = (name: string, value: Uint8Array) => frame(name, value, big(value.length, 3));
    expect(
      await readTags(
        mp3(2, 0, two("TT2", join([0], ascii(TITLE))), two("TP1", join([0], ascii(ARTIST)))),
      ),
    ).toEqual(BOTH);
  });

  it("un MP3 que separa los 255 para que no parezcan sonido", async () => {
    const title = join([1], wide(TITLE));
    const inside = join(frame("TIT2", title), new Uint8Array(20));
    const apart = new Uint8Array(
      [...inside].flatMap((byte) => (byte === 0xff ? [byte, 0] : [byte])),
    );
    const blob = file(ascii("ID3"), [3, 0, 0x80], synced(apart.length), apart, SOUND);
    expect((await readTags(blob)).title).toBe(TITLE);
  });

  it("si no dice quién la canta, vale el del disco", async () => {
    expect(await readTags(mp3(3, 0, frame("TPE2", join([0], ascii(ARTIST)))))).toEqual({
      title: "",
      artist: ARTIST,
    });
  });

  it("un M4A, con lo anotado adelante o atrás del sonido", async () => {
    const about = box("ilst", m4a("©nam", TITLE), m4a("©ART", ARTIST));
    const moov = box("moov", box("trak", SOUND), box("udta", box("meta", big(0), about)));
    const kind = box("ftyp", ascii("M4A "), big(0));
    const sound = box("mdat", SOUND);
    expect(await readTags(file(kind, moov, sound))).toEqual(BOTH);
    expect(await readTags(file(kind, sound, moov))).toEqual(BOTH);
    // El sonido, con su largo escrito en ocho bytes.
    const long = join(big(1), ascii("mdat"), big(SOUND.length + 16, 8), SOUND);
    expect(await readTags(file(kind, long, moov))).toEqual(BOTH);
  });

  it("un FLAC, con más de un autor", async () => {
    const line = (value: string) => join(little(utf8(value).length), utf8(value));
    const notes = join(
      line("quien lo hizo"),
      little(3),
      line(`TITLE=${TITLE}`),
      line(`artist=${ARTIST}`),
      line("ARTIST=Otro"),
    );
    const block = (kind: number, bytes: Uint8Array) => join([kind], big(bytes.length, 3), bytes);
    expect(
      await readTags(file(ascii("fLaC"), block(0, new Uint8Array(34)), block(0x84, notes), SOUND)),
    ).toEqual({ title: TITLE, artist: `${ARTIST}, Otro` });
  });

  it("lo que no dice nada, o está roto, no molesta", async () => {
    const title = frame("TIT2", join([3], utf8(TITLE)));
    for (const blob of [
      file(),
      file(SOUND),
      file(ascii("RIFF"), big(500), ascii("WAVE"), SOUND),
      file(ascii("fLaC"), [0x84], big(9000, 3), SOUND),
      file(ascii("fLaC")),
      file(box("ftyp", ascii("M4A "), big(0)), big(3), ascii("moov")),
      file(ascii("ID3"), [3, 0, 0], synced(9000), title.subarray(0, 8)),
      mp3(3, 0, frame("COMM", SOUND, big(0xffff_ffff))),
    ]) {
      expect(await readTags(blob)).toEqual(NONE);
    }
  });
});
