// Lo que dice la voz que anuncia las partes, y cómo se junta en un archivo.
// Lo usa `build-voice.mjs`.
import { LEAD, STEP, strength } from "../apps/web/src/voice/settle.ts";

/** Cómo se pronuncia cada número. Se cuentan los golpes del compás que falta: los hay hasta de doce. */
const NUMBERS = [
  ...["ˈuno", "dˈos", "tɾˈes", "kwˈatɾo", "sˈinko", "sˈAs"],
  ...["sjˈete", "ˈoʧo", "nwˈeβe", "djˈes", "ˈonse", "dˈose"],
];

/**
 * Cada nombre, cómo se pronuncia y hasta qué número se lo oye decir. Los sabe reconocer
 * `apps/web/src/voice/names.ts`.
 */
const PARTS = {
  intro: ["ˈintɾo", 2],
  verso: ["bˈeɾso", 6],
  estrofa: ["ˌestɾˈofa", 4],
  "pre-coro": ["pɾˈekˈoɾo", 3],
  coro: ["kˈoːɾo", 4],
  "post-coro": ["pˈostkˈoɾo", 0],
  estribillo: ["ˌestɾiβˈiʎo", 3],
  puente: ["pwˈente", 4],
  interludio: ["ˌinteɾlˈuðjo", 3],
  instrumental: ["ˌinstɾumentˈal", 3],
  solo: ["sˈolo", 0],
  final: ["finˈal", 2],
  tag: ["tˈaɡ", 0],
  espontaneo: ["ˌespontˈaneo", 0],
  ministracion: ["mˌinistɾasjˈon", 0],
  oracion: ["ˌoɾasjˈon", 0],
  click: ["klˈik", 0],
  pad: ["pˈad", 0],
};
/** Las indicaciones para los que tocan. Tienen que ser las de `apps/web/src/song/hints.ts`. */
const HINTS = {
  suave: "swˈaβe",
  fuerte: "fwˈeɾte",
  "va subiendo": "bˌa suβjˈendo",
  todos: "tˈoðos",
  "solo voces": "sˌolo βˈoses",
  "solo piano": "sˌolo pjˈano",
  "solo bateria": "sˌolo βateɾˈia",
  // «Sin batería» se oye «batería»: justo lo contrario.
  "sale la bateria": "sˈale la bateɾˈia",
  "entra la bateria": "ˈentɾa la bateɾˈia",
  "entra la banda": "ˈentɾa la βˈanda",
  "corte al final": "kˈoɾte al finˈal",
  "ultima vez": "ˈultima βˈes",
};
/** Las que nadie nombró: «Parte 1», «Parte 2». */
const UNNAMED = "pˈaɾte";

const numbered = (name, sounds, most) =>
  NUMBERS.slice(0, most).map((number, index) => ({
    key: `${name} ${index + 1}`,
    sounds: `${sounds} ${number}`,
    speed: 0.92,
  }));

/**
 * Todo lo que hay que decir: con qué clave lo busca la app, cómo suena y a qué velocidad. Los nombres van más
 * despacio que los números, que con un tempo rápido tienen menos de medio segundo.
 */
export const PHRASES = [
  ...NUMBERS.map((sounds, index) => ({ key: String(index + 1), sounds, speed: 1 })),
  ...Object.entries(PARTS).flatMap(([name, [sounds, most]]) => [
    { key: name, sounds, speed: 0.92 },
    ...numbered(name, sounds, most),
  ]),
  ...numbered("parte", UNNAMED, NUMBERS.length),
  ...Object.entries(HINTS).map(([key, sounds]) => ({ key, sounds, speed: 0.92 })),
];

/**
 * Suelta, una palabra corta sale mal dicha. Entonces va al principio de una frase, seguida de una que empieza
 * con «t»: para decirla, la voz se calla un instante, y ahí se corta.
 */
export const inPhrase = (sounds) => `${sounds}, ${NUMBERS[2]}, ${NUMBERS[3]}.`;
/** Entre qué momentos, contando desde el final de la frase, cae ese silencio. */
const PAUSE = [0.68, 1];

/** Entre una y otra, para que al cambiarles la frecuencia no se mezclen. */
const GAP = 0.05;

/** Lo que se dijo antes de «tres, cuatro». */
export function cut(samples, rate, speed) {
  const levels = strength(samples, rate, 0.012);
  const enough = Math.max(...levels) / 9;
  const last = levels.findLastIndex((one) => one > enough);
  const pauses = [];
  for (let at = levels.findIndex((one) => one > enough); at < last; at++) {
    const length = levels.subarray(at).findIndex((one) => one > enough);
    const before = (last - at) * STEP * speed;
    if (length > 0 && before > PAUSE[0] && before < PAUSE[1]) pauses.push([at, length]);
    at += length;
  }
  const [longest] = pauses.sort(([, one], [, other]) => other - one);
  if (!longest) throw new Error("no se encontró dónde termina la palabra");
  const [from, length] = longest;
  return samples.slice(0, Math.round((from + length / 2) * rate * STEP));
}

/** Todas las palabras en un solo archivo: una lista de dónde está cada una, y el sonido. */
export function pack(words, rate, made, compress) {
  const gap = Math.round(GAP * rate);
  const places = {};
  let length = gap;
  for (const [key, word] of words) {
    places[key] = [length, word.length];
    length += word.length + gap;
  }
  const sound = new Float32Array(length);
  for (const [key, word] of words) sound.set(word, places[key][0]);
  const lead = Math.round(LEAD * rate);
  const list = Buffer.from(JSON.stringify({ made, rate, lead, words: places }));
  const head = Buffer.alloc(8);
  head.write("WFV1", "latin1");
  head.writeUInt32LE(list.length, 4);
  return Buffer.concat([head, list, compress(sound, rate)]);
}
