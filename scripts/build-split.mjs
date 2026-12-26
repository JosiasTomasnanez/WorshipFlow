// Arma lo que la app usa para separar una canción entera en voz, batería, bajo y lo demás. Lo usa `npm run wasm`.
//
// Es lo que aprendió Spleeter, de Deezer, que lo publicó con licencia libre. En el repositorio no está: se baja al
// compilar, se comprueba que sea exactamente ese y se guarda achicado, un archivo por cada parte. Lo que sale lo lee
// `crates/wf-split`.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FOLDER = "apps/web/src/audio/wasm";
const LICENSE = `${FOLDER}/split.txt`;
/** En el orden en que están adentro del modelo. */
const PARTS = ["voice", "drums", "bass", "rest"];
const out = (part) => `${FOLDER}/split-${part}.bin`;

const SOURCE = "https://github.com/deezer/spleeter/releases/download/v1.4.0/4stems.tar.gz";
const HASH = "3adb4a50ad4eb18c7c4d65fcf4cf2367a07d48408a5eb7d03cd20067429dfaa8";
const TERMS = "https://raw.githubusercontent.com/deezer/spleeter/v2.3.0/LICENSE";
const TERMS_HASH = "b15e40c921ec6fe997e0d88ddab9c26fb915bebbbb9496530d3f98f317d4325a";

/** De a cuántos números comparten el tamaño. */
const BLOCK = 16;
/** Con cuántos bits va cada tabla, según cuántos números tiene. Las chicas se notan mucho, y casi no ocupan. */
const BITS = [
  [250_000, 8],
  [500_000, 5],
  [2_000_000, 4],
  [Number.POSITIVE_INFINITY, 3],
];

const hash = (...parts) =>
  parts.reduce((sum, part) => sum.update(part), createHash("sha256")).digest();

async function get(address, wanted) {
  const answer = await fetch(address);
  const got = Buffer.from(await answer.arrayBuffer());
  const sum = hash(got).toString("hex");
  if (sum !== wanted) throw new Error(`${address}: ${answer.status}, llegó otra cosa (${sum})`);
  return got;
}

async function download(folder) {
  const file = path.join(folder, "modelo.tar.gz");
  writeFileSync(file, await get(SOURCE, HASH));
  const names = ["model.index", "model.data-00000-of-00001"];
  const { status, stderr } = spawnSync("tar", ["-xzf", file, "-C", folder, ...names]);
  if (status !== 0) throw new Error(`tar: ${stderr}`);
  return names.map((name) => readFileSync(path.join(folder, name)));
}

/** Un número de largo variable, de a siete bits. */
function number(bytes, at) {
  let [value, size] = [0, 1];
  for (let next = at; ; next++) {
    value += (bytes[next] & 127) * size;
    if (bytes[next] < 128) return [value, next + 1];
    size *= 128;
  }
}

/** Los campos de un mensaje, por número. De los repetidos queda el último. */
function fields(bytes) {
  const all = new Map();
  for (let at = 0; at < bytes.length; ) {
    let tag;
    [tag, at] = number(bytes, at);
    const [field, kind] = [Math.floor(tag / 8), tag % 8];
    let value;
    if (kind === 0) [value, at] = number(bytes, at);
    else {
      let size = kind === 5 ? 4 : 8;
      if (kind === 2) [size, at] = number(bytes, at);
      value = bytes.subarray(at, at + size);
      at += size;
    }
    all.set(field, value);
  }
  return all;
}

/** Los nombres de un tramo del índice. Cada uno dice cuánto se parece al de antes. */
function* entries(index, from, size) {
  const block = index.subarray(from, from + size);
  if (index[from + size] !== 0) throw new Error("el índice vino comprimido");
  const end = size - 4 - 4 * block.readUInt32LE(size - 4);
  let name = Buffer.alloc(0);
  for (let at = 0; at < end; ) {
    let [same, more, long] = [0, 0, 0];
    [same, at] = number(block, at);
    [more, at] = number(block, at);
    [long, at] = number(block, at);
    name = Buffer.concat([name.subarray(0, same), block.subarray(at, at + more)]);
    yield [name.toString("latin1"), block.subarray(at + more, at + more + long)];
    at += more + long;
  }
}

/** Dónde está cada tabla. Es el formato en que las guarda TensorFlow. */
function tables(index, data) {
  const foot = index.subarray(-48);
  let at = 0;
  const next = () => {
    let value;
    [value, at] = number(foot, at);
    return value;
  };
  next();
  next();
  const found = new Map();
  for (const [, where] of entries(index, next(), next())) {
    const [from, after] = number(where, 0);
    for (const [name, value] of entries(index, from, number(where, after)[0])) {
      const about = fields(value);
      const [start, size] = [about.get(4) ?? 0, about.get(5) ?? 0];
      found.set(name, () => {
        const bytes = data.subarray(start, start + size);
        return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + size));
      });
    }
  }
  return (name) => {
    const table = found.get(name);
    if (!table) throw new Error(`falta ${name}`);
    return table();
  };
}

const plain = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength);

/** Cada tantos números, uno dice el tamaño de un paso, y los demás cuántos pasos son. */
function small(data) {
  const bits = BITS.find(([most]) => data.length < most)[1];
  const [most, blocks] = [2 ** (bits - 1), Math.ceil(data.length / BLOCK)];
  const packed = Buffer.alloc(1 + blocks * (1 + (BLOCK * bits) / 8));
  packed[0] = bits;
  let at = 1;
  const steps = new Int8Array(BLOCK);
  const some = new Float64Array(BLOCK);
  for (let block = 0; block < blocks; block++) {
    let top = 1e-12;
    for (let n = 0; n < BLOCK; n++) {
      some[n] = data[block * BLOCK + n] ?? 0;
      top = Math.max(top, Math.abs(some[n]));
    }
    // El tamaño que deja a todos entrando no es el mejor: conviene que los más grandes se pasen un poco.
    const start = Math.round(10 * Math.log2(top / (most - 0.5)));
    let [best, least] = [0, Number.POSITIVE_INFINITY];
    for (let tried = start - 9; tried <= start + 1; tried++) {
      const size = 2 ** (tried / 10);
      let off = 0;
      for (let n = 0; n < BLOCK; n++) {
        const step = Math.max(-most, Math.min(most - 1, Math.round(some[n] / size)));
        off += (step * size - some[n]) ** 2;
      }
      if (off < least) [best, least] = [tried, off];
    }
    if (best > 25) throw new Error("hay un número demasiado grande");
    const kept = Math.max(0, best + 230);
    const size = 2 ** ((kept - 230) / 10);
    for (let n = 0; n < BLOCK; n++) {
      steps[n] = Math.max(-most, Math.min(most - 1, Math.round(some[n] / size)));
    }
    packed[at++] = kept;
    let [held, count] = [0, 0];
    for (const step of steps) {
      held |= (step + most) << count;
      count += bits;
      while (count >= 8) {
        packed[at++] = held & 255;
        held >>= 8;
        count -= 8;
      }
    }
  }
  return packed;
}

/** Lo que aprendió la red de una parte, en el orden en que lo usa. */
function learned(table, part) {
  // Las capas están numeradas de corrido: primero las siete de la voz, después las de la batería.
  const name = (kind, n) => (n === 0 ? kind : `${kind}_${n}`);
  const norm = (n) =>
    ["gamma", "beta", "moving_mean", "moving_variance"].map((what) =>
      plain(table(`${name("batch_normalization", 12 * part + n)}/${what}`)),
    );
  const layer = (which, n) => [
    small(table(`${which}/kernel`)),
    plain(table(`${which}/bias`)),
    ...norm(n),
  ];
  const six = [0, 1, 2, 3, 4, 5];
  const last = name("conv2d", 7 * part + 6);
  return [
    ...six.flatMap((n) => layer(name("conv2d", 7 * part + n), n)),
    ...six.flatMap((n) => layer(name("conv2d_transpose", 6 * part + n), 6 + n)),
    plain(table(`${last}/kernel`)),
    plain(table(`${last}/bias`)),
  ];
}

/** La última vez se armó con este mismo programa: no hay nada que hacer. */
function ready() {
  try {
    readFileSync(LICENSE);
    return PARTS.every((part) => readFileSync(out(part)).subarray(4, 36).equals(made));
  } catch {
    return false;
  }
}

const here = fileURLToPath(import.meta.url);
process.chdir(path.join(path.dirname(here), ".."));
const made = hash(readFileSync(here));
if (!ready()) {
  const folder = mkdtempSync(path.join(tmpdir(), "separar-"));
  try {
    const table = tables(...(await download(folder)));
    mkdirSync(FOLDER, { recursive: true });
    for (const [n, part] of PARTS.entries()) {
      writeFileSync(out(part), Buffer.concat([Buffer.from("WFS1"), made, ...learned(table, n)]));
    }
    writeFileSync(LICENSE, await get(TERMS, TERMS_HASH));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const total = PARTS.reduce((sum, part) => sum + readFileSync(out(part)).length, 0);
console.log(`Para separar canciones: ${(total / 1024 / 1024).toFixed(1)} MB`);
