// Arma lo que la app usa para separar una canción entera en voz, batería, bajo y lo demás. Lo usa `npm run wasm`.
//
// Es lo que aprendió SCNet, de Weinan Tong y otros, que lo publicaron con licencia libre. En el repositorio no está: se
// baja al compilar, se comprueba que sea exactamente ese y se guarda achicado. Lo que sale lo lee `crates/wf-split`.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FOLDER = "apps/web/src/audio/wasm";
const LICENSE = `${FOLDER}/split.txt`;
const OUT = `${FOLDER}/split-net.bin`;

// Los autores lo dejaron en una carpeta de Drive. Este figura como el de ellos, publicado por otro proyecto.
const SOURCE =
  "https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/v.1.0.6/scnet_checkpoint_musdb18.ckpt";
const HASH = "1bc0d1abb20bfdf966dcd07637bafd03e4bc13653d09ef18bc9b3e342eafe2aa";
const TERMS =
  "https://raw.githubusercontent.com/starrytong/SCNet/5d95bf96b19c3eede63248d171efeca8e3abb948/LICENSE";
const TERMS_HASH = "0bdf1b69335198118ab16cfc50d337b496b8c6d90e83beeaba4643781ab62513";

/** De a cuántos números comparten el tamaño. */
const BLOCK = 16;
/** Con cuántos bits va cada uno. */
const BITS = 8;

const hash = (...parts) =>
  parts.reduce((sum, part) => sum.update(part), createHash("sha256")).digest();

async function get(address, wanted) {
  const answer = await fetch(address);
  const got = Buffer.from(await answer.arrayBuffer());
  const sum = hash(got).toString("hex");
  if (sum !== wanted) throw new Error(`${address}: ${answer.status}, llegó otra cosa (${sum})`);
  return got;
}

/** Lo que hay adentro del archivo, por nombre. Es un ZIP sin comprimir. */
function inside(zip) {
  const end = zip.lastIndexOf("PK\x05\x06", undefined, "latin1");
  const found = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const [size, name, extra, note] = [
      zip.readUInt32LE(at + 24),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
    ];
    const local = zip.readUInt32LE(at + 42);
    const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    // Adentro está todo en una sola carpeta.
    const key = zip.toString("latin1", at + 46, at + 46 + name).replace(/^[^/]*\//, "");
    found.set(key, zip.subarray(from, from + size));
    at += 46 + name + extra + note;
  }
  return found;
}

/** Dónde está cada tabla. Es el formato en que las guarda PyTorch: se leen los nombres, no se ejecuta nada. */
function tables(zip) {
  const files = inside(zip);
  const list = files.get("data.pkl");
  const names = [];
  // Cada texto lleva adelante una X y su largo. Los datos de cada tabla están numerados en el orden de los nombres.
  for (let at = 0; at < list.length - 5; at++) {
    if (list[at] !== 0x58) continue;
    const size = list.readUInt32LE(at + 1);
    if (size > 200) continue;
    const text = list.toString("latin1", at + 5, at + 5 + size);
    if (/^\w+(\.\w+)+$/.test(text)) names.push(text);
  }
  return (name) => {
    const data = files.get(`data/${names.indexOf(name)}`);
    if (!data) throw new Error(`falta ${name}`);
    return new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
  };
}

const plain = (data) => Buffer.from(data.buffer, data.byteOffset, data.byteLength);

/** Cada tantos números, uno dice el tamaño de un paso, y los demás cuántos pasos son. */
function small(data) {
  const [most, blocks] = [2 ** (BITS - 1), Math.ceil(data.length / BLOCK)];
  const packed = Buffer.alloc(1 + blocks * (1 + (BLOCK * BITS) / 8));
  packed[0] = BITS;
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
    for (const step of steps) packed[at++] = step + most;
  }
  return packed;
}

/** Lo que aprendió, en el orden en que lo lee `net.rs`. */
function* learned(table) {
  const both = function* (name) {
    yield small(table(`${name}.weight`));
    yield plain(table(`${name}.bias`));
  };
  const loose = function* (name) {
    yield plain(table(`${name}.weight`));
    yield plain(table(`${name}.bias`));
  };
  for (const down of [0, 1, 2]) {
    for (const group of [0, 1, 2]) {
      yield* both(`encoder.${down}.SDlayer.convs.${group}`);
      for (let touch = 0; touch < 3 - group; touch++) {
        const name = `encoder.${down}.conv_modules.${group}.layers.${touch}`;
        yield* loose(`${name}.0`);
        yield* both(`${name}.1`);
        yield* loose(`${name}.3`);
        yield* loose(`${name}.4`);
        yield* both(`${name}.6`);
      }
    }
    yield* both(`encoder.${down}.globalconv`);
  }
  for (const path of [0, 1, 2, 3, 4, 5]) {
    for (const walk of [0, 1]) {
      const name = (kind) => `separation_net.dp_modules.${path}.${kind}_layers.${walk}`;
      yield* loose(name("norm"));
      const said = table(`${name("linear")}.weight`);
      const plus = table(`${name("linear")}.bias`);
      for (const [n, way] of ["", "_reverse"].entries()) {
        const of = (what) => table(`${name("lstm")}.${what}_l0${way}`);
        yield small(of("weight_ih"));
        yield small(of("weight_hh"));
        const more = of("bias_hh");
        yield plain(of("bias_ih").map((one, at) => one + more[at]));
        // Lo que dice de ida y lo que dice de vuelta vienen juntos, uno al lado del otro.
        const held = said.length / plus.length / 2;
        yield small(said.filter((_, at) => Math.floor(at / held) % 2 === n));
      }
      yield plain(plus);
    }
  }
  for (const up of [0, 1, 2]) {
    // Recibe dos veces lo mismo: es igual que recibirlo una y sumar lo que hace con cada una.
    const near = table(`decoder.${up}.0.conv.weight`);
    const plus = table(`decoder.${up}.0.conv.bias`);
    const twice = (plus.length / 2) * 9;
    const once = near.filter((_, at) => Math.floor(at / twice) % 2 === 0);
    near.forEach((one, at) => {
      const row = Math.floor(at / twice);
      if (row % 2 === 1) once[((row - 1) / 2) * twice + (at % twice)] += one;
    });
    yield small(once);
    yield plain(plus);
    for (const [group, wide] of [3, 4, 16].entries()) {
      const name = `decoder.${up}.1.convtrs.${group}`;
      const [cells, plus] = [table(`${name}.weight`), table(`${name}.bias`)];
      if (up < 2) {
        yield small(cells);
        yield plain(plus);
        continue;
      }
      // Vienen batería, bajo, lo demás y voz, con cuatro números cada una. Lo demás es lo que queda: no hace falta.
      const order = [3, 0, 1].flatMap((part) => [0, 1, 2, 3].map((n) => part * 4 + n));
      const rows = cells.length / plus.length / wide;
      const kept = new Float32Array(rows * order.length * wide);
      for (let row = 0; row < rows; row++) {
        for (const [to, from] of order.entries()) {
          const at = (row * plus.length + from) * wide;
          kept.set(cells.subarray(at, at + wide), (row * order.length + to) * wide);
        }
      }
      yield small(kept);
      yield plain(Float32Array.from(order, (from) => plus[from]));
    }
  }
}

/** La última vez se armó con este mismo programa: no hay nada que hacer. */
function ready() {
  try {
    readFileSync(LICENSE);
    return readFileSync(OUT).subarray(4, 36).equals(made);
  } catch {
    return false;
  }
}

const here = fileURLToPath(import.meta.url);
process.chdir(path.join(path.dirname(here), ".."));
const made = hash(readFileSync(here));
if (!ready()) {
  const table = tables(await get(SOURCE, HASH));
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(OUT, Buffer.concat([Buffer.from("WFS1"), made, ...learned(table)]));
  writeFileSync(LICENSE, await get(TERMS, TERMS_HASH));
}
console.log(`Para separar canciones: ${(readFileSync(OUT).length / 1024 / 1024).toFixed(1)} MB`);
