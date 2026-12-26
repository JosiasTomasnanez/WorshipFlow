// Arma los instrumentos con los que la app toca una canción a partir de sus acordes. Lo usa `npm run wasm`.
//
// Son grabaciones de músicos de verdad, de una biblioteca de uso libre. En el repositorio no hay audio: se la
// baja al compilar, se comprueba que sea exactamente esa y se guardan solo las notas que hacen falta, tal
// como vienen. Lo que sale lo lee `crates/wf-band/src/sounds.rs`.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zstdDecompressSync } from "node:zlib";

const OUT = "apps/web/src/audio/wasm/instruments.bin";
const LICENSE = "apps/web/src/audio/wasm/instruments.txt";

/** MuseScore General HQ, empaquetada por Ubuntu. */
const PACKAGE = "musescore-general-soundfont_0.2.1-1_all.deb";
const SOURCES = [
  `https://archive.ubuntu.com/ubuntu/pool/universe/m/musescore-general-soundfont/${PACKAGE}`,
  // Donde queda guardada para siempre, si algún día la sacan de ahí.
  `https://launchpad.net/ubuntu/+archive/primary/+files/${PACKAGE}`,
];
const PACKAGE_HASH = "e6af0c766f01aef2602ecf785633d152be6a262907426ad2bdc1e873516ae183";
const FONT = "./usr/share/sounds/sf3/MuseScore_General_Full.sf3";
const COPYRIGHT = "./usr/share/doc/musescore-general-soundfont/copyright";

/** Un pedazo de batería o de percusión: no tiene nota. */
const piece = (sample, seconds = 9) => ({ notes: { 60: sample }, seconds });

/**
 * Qué notas lleva cada instrumento: la que suena, y cómo se llama su grabación. Las demás salen de la más
 * cercana. `seconds` es cuánto se guarda de cada una; con dos lados, van los dos. Con `loops`, la biblioteca
 * dice qué pedazo repetir para que dure más que la grabación.
 */
const VOICES = {
  piano: {
    sides: ["(L)", "(R)"],
    seconds: (note) => (note < 48 ? 5 : note < 58 ? 4.5 : note < 71 ? 4 : 3),
    notes: {
      29: "Piano MF F0",
      35: "Piano MF B0",
      40: "Piano MF E1",
      45: "Piano MF A1",
      50: "Piano MF D2",
      55: "Piano MF G2",
      60: "Piano MF C3",
      64: "Piano MF E3",
      69: "Piano MF A3",
      72: "Piano MF C4",
      76: "Piano MF E4",
      79: "Piano MF G4",
      83: "Piano MF B4",
      91: "Piano MF G5",
    },
  },
  bass: {
    loops: true,
    notes: {
      28: "Finger Bass EO",
      30: "Finger Bass E2",
      32: "Finger Bass E4",
      34: "Finger Bass A1",
      36: "Finger Bass A3",
      39: "Finger Bass D1",
      41: "Finger Bass D3",
      43: "Finger Bass GO",
      48: "Finger Bass G5",
    },
  },
  acoustic: {
    loops: true,
    notes: {
      40: "Steel Gtr E3",
      45: "Steel Gtr A3",
      50: "Steel Gtr D4",
      55: "Steel Gtr G4",
      59: "Steel Gtr B4",
      64: "Steel Gtr E5",
      69: "Steel Gtr A5",
      71: "Steel Gtr B6",
      76: "Steel Gtr E6",
    },
  },
  electric: {
    loops: true,
    notes: {
      40: "Clean F10",
      45: "Clean F20",
      50: "Clean F30",
      55: "Clean F40",
      59: "Clean F50",
      64: "Clean F60",
      69: "Clean F65",
      71: "Clean F67",
      76: "Clean F612",
      79: "Clean F615",
    },
  },
  organ: {
    loops: true,
    notes: {
      43: "B3 G3",
      48: "B3 C4",
      53: "B3 F#4",
      59: "B3 B4",
      63: "B3 F5",
      68: "B3 G#5",
      72: "B3 C6",
      75: "B3 D#6",
      80: "B3 G#6",
    },
  },
  strings: {
    loops: true,
    notes: {
      43: "Celli_G1_v1L",
      50: "Celli_D2_v1L",
      57: "Celli_A2_v1L",
      62: "Violas_D3_v1L",
      66: "Violins_F#3_v1L",
      72: "Violins_C4_v1L",
      76: "Violins_E4_v1L",
      79: "Violins_G4_v1L",
    },
  },
  kick: piece("Power Bass Drum 2"),
  kickSoft: piece("Std Kick 3"),
  snare: piece("Std Snr 1"),
  snareLoud: piece("RmPwr 2-1"),
  rim: piece("Rim Tap"),
  hat: piece("Hi-Hat Closed"),
  hatOpen: piece("Hi-Hat Half-Open", 2),
  hatFoot: piece("Hi-Hat Foot"),
  crash: piece("Crsh 1", 4.5),
  crashOther: piece("Crsh 2", 4),
  ride: piece("Ride1"),
  bell: piece("BellRide", 2.5),
  tomLow: piece("Low Flr Studio"),
  tomFloor: piece("Flr Studio"),
  tomMid: piece("Md Studio(L)"),
  tomHigh: piece("Hi Studio"),
  clap: piece("Clap"),
  tambourine: piece("Tambourine"),
  shaker: piece("Small Shaker"),
  conga: piece("High Conga"),
  congaLow: piece("Low Tumba"),
  congaSlap: piece("Closed Slap"),
  bongo: piece("Bongo Rim"),
  bongoLow: piece("Low Bongo"),
  guiroLong: piece("Guiro Up"),
  guiroShort: piece("Guiro Down"),
  cowbell: piece("Cow Bell"),
  timbale: piece("High Timbale", 1.2),
  timbaleLow: piece("Low Timbale", 1.2),
};

const hash = (data) => createHash("sha256").update(data).digest("hex");
const text = (data) => data.toString("latin1").split("\0")[0];

/** Lo que hay adentro de un `.deb`: una lista de archivos, uno atrás del otro. */
function fromPackage(deb, name) {
  for (let at = 8; at + 60 <= deb.length; ) {
    const size = Number(text(deb.subarray(at + 48, at + 58)));
    const file = deb.subarray(at + 60, at + 60 + size);
    if (text(deb.subarray(at, at + 16)).trim() === name) return file;
    at += 60 + size + (size % 2);
  }
  throw new Error(`el paquete no trae ${name}`);
}

function fromTar(tar, name) {
  for (let at = 0; at + 512 <= tar.length; ) {
    const size = Number.parseInt(text(tar.subarray(at + 124, at + 136)), 8) || 0;
    if (text(tar.subarray(at, at + 100)) === name) return tar.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error(`el paquete no trae ${name}`);
}

/** Las secciones de un SoundFont, por su nombre de cuatro letras. */
function chunksOf(font, start = 0, end = font.length, found = {}) {
  for (let at = start; at + 8 <= end; ) {
    const [name, size] = [text(font.subarray(at, at + 4)), font.readUInt32LE(at + 4)];
    if (name === "RIFF" || name === "LIST") chunksOf(font, at + 12, at + 8 + size, found);
    else found[name] = font.subarray(at + 8, at + 8 + size);
    at += 8 + size + (size % 2);
  }
  return found;
}

/** Cada grabación, con lo que la biblioteca anota de ella. */
function samplesOf(font) {
  const { shdr, smpl } = chunksOf(font);
  const samples = new Map();
  for (let at = 0; at + 46 <= shdr.length; at += 46) {
    const [start, end, from, to, rate] = [20, 24, 28, 32, 36].map((k) => shdr.readUInt32LE(at + k));
    samples.set(text(shdr.subarray(at, at + 20)), {
      ogg: smpl.subarray(start, end),
      rate,
      loop: [from, to],
      cents: shdr.readInt8(at + 41),
    });
  }
  return samples;
}

/** Los paquetes de un archivo Ogg hasta pasar tantos cuadros, y cuántos quedaron. */
function packetsOf(ogg, most) {
  const packets = [];
  let [open, frames] = [[], 0];
  for (let at = 0; at < ogg.length && frames < most; ) {
    if (text(ogg.subarray(at, at + 4)) !== "OggS") throw new Error("una grabación está dañada");
    const count = ogg[at + 26];
    const lengths = ogg.subarray(at + 27, at + 27 + count);
    frames = Number(ogg.readBigInt64LE(at + 6));
    at += 27 + count;
    for (const length of lengths) {
      open.push(ogg.subarray(at, at + length));
      at += length;
      if (length === 255) continue;
      packets.push(Buffer.concat(open));
      open = [];
    }
  }
  return { packets, frames };
}

/** Todas las grabaciones se comprimieron igual, y cada una repite la misma explicación: va una sola vez. */
function pack(samples) {
  const [heads, blobs, index] = [new Map(), [], {}];
  let size = 0;
  const add = (data) => {
    blobs.push(data);
    size += data.length;
    return [size - data.length, data.length];
  };
  const store = (name, seconds, loops) => {
    const sample = samples.get(name);
    if (!sample) throw new Error(`la biblioteca no trae ${name}`);
    const { packets, frames } = packetsOf(sample.ogg, loops ? 1 / 0 : seconds * sample.rate);
    const [first, , setup, ...sound] = packets;
    const head = Buffer.concat([first, setup]);
    const key = hash(head);
    if (!heads.has(key)) heads.set(key, add(head));
    const [at, bytes] = add(
      Buffer.concat(
        sound.flatMap((packet) => {
          const length = Buffer.alloc(2);
          length.writeUInt16LE(packet.length);
          return [length, packet];
        }),
      ),
    );
    return { head: [...heads.keys()].indexOf(key), at, bytes, frames, rate: sample.rate };
  };
  for (const [voice, { notes, sides = [""], seconds = 9, loops = false }] of Object.entries(
    VOICES,
  )) {
    index[voice] = Object.entries(notes).map(([note, name]) => {
      const { loop, cents } = samples.get(name + sides[0]) ?? {};
      const most = typeof seconds === "function" ? seconds(Number(note)) : seconds;
      return {
        note: Number(note),
        cents,
        ...(loops && { loop }),
        sides: sides.map((side) => store(name + side, most, loops)),
      };
    });
  }
  const list = Buffer.from(JSON.stringify({ made, heads: [...heads.values()], voices: index }));
  const start = Buffer.alloc(8);
  start.write("WFI1", "latin1");
  start.writeUInt32LE(list.length, 4);
  return Buffer.concat([start, list, ...blobs]);
}

async function download() {
  const problems = [];
  for (const source of SOURCES) {
    try {
      const answer = await fetch(source);
      const deb = Buffer.from(await answer.arrayBuffer());
      if (hash(deb) === PACKAGE_HASH) return deb;
      problems.push(`${source}: ${answer.status}, llegó otra cosa`);
    } catch (error) {
      problems.push(`${source}: ${error.cause?.message ?? error.message}`);
    }
  }
  throw new Error(`No se pudieron bajar los instrumentos.\n${problems.join("\n")}`);
}

/** La última vez se armó con este mismo programa: no hay nada que hacer. */
function ready() {
  try {
    const saved = readFileSync(OUT);
    const list = saved.subarray(8, 8 + saved.readUInt32LE(4));
    readFileSync(LICENSE);
    return JSON.parse(list).made === made;
  } catch {
    return false;
  }
}

process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const made = hash(readFileSync(fileURLToPath(import.meta.url)));
if (!ready()) {
  const tar = zstdDecompressSync(fromPackage(await download(), "data.tar.zst"));
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, pack(samplesOf(fromTar(tar, FONT))));
  writeFileSync(LICENSE, fromTar(tar, COPYRIGHT));
}
const megabytes = (readFileSync(OUT).length / 1024 / 1024).toFixed(1);
console.log(`Instrumentos: ${Object.keys(VOICES).length}, ${megabytes} MB`);
