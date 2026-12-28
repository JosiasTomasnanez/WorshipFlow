// Arma la voz con la que la app anuncia las partes. Lo usa `npm run wasm`.
//
// Habla Kokoro, un modelo de voz de uso libre. En el repositorio no hay audio: el modelo se baja al compilar, se
// comprueba que sea exactamente ese y se le hace decir cada palabra de `voice-words.mjs`. En la app van solo las
// palabras: lo que sale lo lee `apps/web/src/voice/speech.ts`.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { settle } from "../apps/web/src/voice/settle.ts";
import { cut, inPhrase, PHRASES, pack } from "./voice-words.mjs";

const OUT = "apps/web/src/audio/wasm/voice.pack";
const LICENSE = "apps/web/src/audio/wasm/voice.txt";

const MODEL = "kokoro-multi-lang-v1_0";
const SOURCE = `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${MODEL}.tar.bz2`;
/**
 * Lo que se usa del modelo, y cómo tiene que venir. No se mira el paquete entero: a veces lo suben de nuevo porque
 * cambió algo de otro idioma, y lo de acá sigue igual.
 */
const FILES = {
  "model.onnx": "b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11",
  "voices.bin": "1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29",
  "tokens.txt": "6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425",
  LICENSE: "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
};
/** «Dora», una mujer que habla en español. Con la banda encima se le entiende más que a las otras. */
const SPEAKER = 28;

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

/** Baja el modelo y deja en `folder` los archivos que hacen falta. */
async function download(folder) {
  const answer = await fetch(SOURCE);
  if (!answer.ok) throw new Error(`${SOURCE}: ${answer.status}`);
  const packed = path.join(folder, "modelo.tar.bz2");
  writeFileSync(packed, Buffer.from(await answer.arrayBuffer()));
  const wanted = Object.keys(FILES).map((name) => `${MODEL}/${name}`);
  run("tar", ["-xjf", packed, "-C", folder, ...wanted]);
  const file = (name) => path.join(folder, MODEL, name);
  for (const [name, expected] of Object.entries(FILES)) {
    if (hash(readFileSync(file(name))) !== expected) throw new Error(`${name}: llegó otra cosa`);
  }
  return file;
}

async function speak(file) {
  const { default: sherpa } = await import("sherpa-onnx-node");
  const speaker = new sherpa.OfflineTts({
    model: {
      kokoro: {
        model: file("model.onnx"),
        voices: file("voices.bin"),
        tokens: file("tokens.txt"),
      },
      numThreads: availableParallelism(),
      provider: "cpu",
    },
  });
  const words = new Map();
  for (const { key, sounds, speed } of PHRASES) {
    const phonemeCodepoints = [Array.from(inPhrase(sounds), (letter) => letter.codePointAt(0))];
    const { samples, sampleRate } = speaker.generate({
      text: key,
      generationConfig: { sid: SPEAKER, speed, phonemeCodepoints },
    });
    try {
      words.set(key, settle(cut(samples, sampleRate, speed), sampleRate));
    } catch (error) {
      throw new Error(`«${key}»: ${error.message}`);
    }
  }
  return { words, rate: speaker.sampleRate };
}

const compress = (sound, rate) =>
  run(
    "cargo",
    ["run", "--quiet", "--release", "-p", "wf-encode", "--example", "pack", "--", String(rate)],
    Buffer.from(sound.buffer),
  );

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
const sources = [here, "scripts/voice-words.mjs", "apps/web/src/voice/settle.ts"];
const made = hash(...sources.map((file) => readFileSync(file)));
if (!ready()) {
  const folder = mkdtempSync(path.join(tmpdir(), "voz-"));
  try {
    const file = await download(folder);
    const { words, rate } = await speak(file);
    mkdirSync(path.dirname(OUT), { recursive: true });
    writeFileSync(OUT, pack(words, rate, made, compress));
    writeFileSync(LICENSE, readFileSync(file("LICENSE")));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const megabytes = (readFileSync(OUT).length / 1024 / 1024).toFixed(1);
console.log(`Voz: ${PHRASES.length} frases, ${megabytes} MB`);
