// Arma lo que la app usa para entender qué parte nombra la voz guía de una canción. Lo usa `npm run wasm`.
//
// Es Whisper, un modelo de voz de uso libre, en su tamaño más chico. En el repositorio no está: se baja al compilar, se
// comprueba que sea exactamente ese y se guarda solo lo que hace falta para elegir entre las frases de
// `part-words.mjs`. Lo que sale lo lee `crates/wf-words`.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readModel } from "./onnx.mjs";
import { cutter, phrasesIn, waysOf } from "./part-words.mjs";

const OUT = "apps/web/src/audio/wasm/words.bin";
const LICENSE = "apps/web/src/audio/wasm/words.txt";
const MODEL = "sherpa-onnx-whisper-tiny";
const SOURCE = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${MODEL}.tar.bz2`;
const HASH = "c46116994e539aa165266d96b325252728429c12535eb9d8b6a2b10f129e66b1";
const TERMS = "https://raw.githubusercontent.com/openai/whisper/v20240930/LICENSE";
const TERMS_HASH = "b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d";

/** Con cuántos bits se guarda cada número, y de a cuántos comparten el tamaño. Con menos ya entiende peor. */
const BITS = 5;
const BLOCK = 32;
/** Cuánto escucha de cada frase: cuadros de dos centésimas. Con más tarda más y no entiende mejor. */
const FRAMES = 150;
const LONGEST = 24;
const LAYERS = 4;

const START = 50258;
/** Con qué número pide cada idioma, y cuánto se lo ayuda: una palabra suelta le suena más a inglés. */
const LANGUAGES = { es: [50262, 3.5], en: [50259, 0] };
const WRITE = 50359;
const WITHOUT_TIMES = 50363;
const END = 50257;

const hash = (...parts) =>
  parts.reduce((sum, part) => sum.update(part), createHash("sha256")).digest("hex");

function run(command, args, input) {
  const { status, error, stdout, stderr } = spawnSync(command, args, {
    input,
    maxBuffer: 1 << 28,
  });
  if (status !== 0) throw error ?? new Error(`${command}: ${stderr}`);
  return stdout;
}

async function get(address, wanted) {
  const answer = await fetch(address);
  const got = Buffer.from(await answer.arrayBuffer());
  if (hash(got) !== wanted) throw new Error(`${address}: ${answer.status}, llegó otra cosa`);
  return got;
}

/** Baja el modelo y deja en `folder` los archivos que hacen falta. */
async function download(folder) {
  const file = path.join(folder, "modelo.tar.bz2");
  writeFileSync(file, await get(SOURCE, HASH));
  const wanted = ["tiny-encoder.onnx", "tiny-decoder.onnx", "tiny-tokens.txt"];
  run("tar", ["-xjf", file, "-C", folder, ...wanted.map((name) => `${MODEL}/${name}`)]);
  return (name) => readFileSync(path.join(folder, MODEL, name));
}

const numbers = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength);

/** Cada tantos números, qué tan grande es el mayor, y todos los demás en proporción a ese. */
function small(data) {
  const blocks = Math.ceil(data.length / BLOCK);
  const wide = 2 + (BLOCK * BITS) / 8;
  const out = Buffer.alloc(blocks * wide);
  const most = 2 ** (BITS - 1);
  for (let block = 0; block < blocks; block++) {
    const some = data.subarray(block * BLOCK, (block + 1) * BLOCK);
    const top = some.reduce((one, other) => (Math.abs(other) > Math.abs(one) ? other : one), 0);
    // El mayor cae justo en el número más chico que entra, que es negativo: por eso el signo va en el tamaño.
    const size = Math.abs(top) / (most - 1);
    const kept = size === 0 ? 0 : Math.round((Math.log2(size) + 24) * 2048);
    out.writeUInt16LE(kept, block * wide);
    let [held, count, at] = [0, 0, block * wide + 2];
    for (let n = 0; n < BLOCK; n++) {
      const step = size === 0 ? 0 : Math.round((some[n] ?? 0) / size);
      held |= (Math.max(-most, Math.min(most - 1, step)) + most) << count;
      count += BITS;
      while (count >= 8) {
        out[at++] = held & 255;
        held >>= 8;
        count -= 8;
      }
    }
  }
  return out;
}

/** Las tablas que usa cada mitad, en el orden en que las usa. */
function inOrder({ tables, steps }) {
  const kept = [];
  for (const { does, uses } of steps) {
    if (!["Conv", "MatMul", "Mul", "Add"].includes(does)) continue;
    for (const name of uses) {
      const one = tables.get(name);
      if (!one || one.data.length < 80) continue;
      if (does !== "Conv" || one.dims.length !== 3) kept.push(one);
      else {
        // Cada cuadro se mira con los de al lado: es lo mismo que una tabla tres veces más larga.
        const [out, into, around] = one.dims;
        const data = new Float32Array(one.data.length);
        for (let o = 0; o < out; o++)
          for (let i = 0; i < into; i++)
            for (let a = 0; a < around; a++)
              data[(a * into + i) * out + o] = one.data[(o * into + i) * around + a];
        kept.push({ dims: [around * into, out], data });
      }
    }
  }
  return kept.map(({ dims, data }) => (dims.length === 1 ? numbers(data) : small(data)));
}

function rows({ dims, data }, which) {
  const wide = dims[1];
  const out = new Float32Array(which.length * wide);
  which.forEach((row, at) => {
    out.set(data.subarray(row * wide, (row + 1) * wide), at * wide);
  });
  return out;
}

const upTo = (count) => Array.from({ length: count }, (_, n) => n);

function build(file) {
  const pieces = file("tiny-tokens.txt")
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => Buffer.from(line.slice(0, line.lastIndexOf(" ")), "base64"));
  const cut = cutter(pieces);
  // Del vocabulario entero queda solo lo que se usa, con otro número.
  const used = [];
  const places = new Map();
  const place = (piece) => {
    if (!places.has(piece)) {
      places.set(piece, used.length);
      used.push(piece);
    }
    return places.get(piece);
  };
  const end = place(END);
  const languages = Object.entries(LANGUAGES).map(([code, [language, lean]]) => ({
    code,
    lean,
    start: [START, language, WRITE, WITHOUT_TIMES].map(place),
    phrases: phrasesIn(code).map((phrase) => ({
      part: phrase.part,
      ways: waysOf(code, phrase, cut).map((way) => way.map(place)),
    })),
  }));
  const [ear, mouth] = ["tiny-encoder.onnx", "tiny-decoder.onnx"].map((name) =>
    readModel(file(name)),
  );
  const heard = inOrder(ear);
  // Los lugares de cada cuadro van después de las dos primeras tablas, con sus sumas.
  const frames = small(rows(ear.tables.get("audioEncoder.positional_embedding"), upTo(FRAMES)));
  heard.splice(4, 0, frames);
  const words = small(rows(mouth.tables.get("textDecoder.token_embedding.weight"), used));
  const turns = small(rows(mouth.tables.get("textDecoder.positional_embedding"), upTo(LONGEST)));
  const learned = [...heard, words, turns, ...inOrder(mouth)];
  const sizes = { bits: BITS, layers: LAYERS, pieces: used.length, frames: FRAMES };
  const pack = () => {
    const list = Buffer.from(JSON.stringify({ made, ...sizes, longest: LONGEST, end, languages }));
    const head = Buffer.alloc(8);
    head.write("WFW1", "latin1");
    head.writeUInt32LE(list.length, 4);
    return Buffer.concat([head, list, ...learned]);
  };
  // Hay frases que le suenan a todo. Para descontarlo se lo hace escuchar silencio y ruido, una sola vez.
  const plain = JSON.parse(
    run("cargo", ["run", "--quiet", "--release", "-p", "wf-words", "--example", "plain"], pack()),
  );
  for (const [which, { phrases }] of languages.entries()) {
    for (const [n, phrase] of phrases.entries()) phrase.plain = Number(plain[which][n].toFixed(2));
  }
  return pack();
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

const here = fileURLToPath(import.meta.url);
process.chdir(path.join(path.dirname(here), ".."));
const sources = [here, "scripts/part-words.mjs", "scripts/onnx.mjs"];
const made = hash(...sources.map((file) => readFileSync(file)));
if (!ready()) {
  const folder = mkdtempSync(path.join(tmpdir(), "palabras-"));
  try {
    const file = await download(folder);
    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, build(file));
    writeFileSync(LICENSE, await get(TERMS, TERMS_HASH));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
console.log(`Palabras de la guía: ${(readFileSync(OUT).length / 1024 / 1024).toFixed(1)} MB`);
