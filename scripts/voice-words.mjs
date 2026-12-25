// Lo que dice la voz que anuncia las partes, y cómo se deja cada palabra lista para caer justo en el golpe.
// Lo usa `build-voice.mjs`.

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
];

/**
 * Suelta, una palabra corta sale mal dicha. Entonces va al principio de una frase, seguida de una que empieza
 * con «t»: para decirla, la voz se calla un instante, y ahí se corta.
 */
export const inPhrase = (sounds) => `${sounds}, ${NUMBERS[2]}, ${NUMBERS[3]}.`;
/** Entre qué momentos, contando desde el final de la frase, cae ese silencio. */
const PAUSE = [0.68, 1];

/** Cuánto antes del golpe empieza cada palabra, en segundos. Lo que se oye en el golpe es la primera vocal. */
export const LEAD = 0.1;
/** Entre una y otra, para que al cambiarles la frecuencia no se mezclen. */
const GAP = 0.05;
/** Con cuánta fuerza habla: como una guía grabada, sin tapar el click. */
const LOUDNESS = 0.14;
const LOUDEST = 0.9;
/** Cada cuánto se mide la fuerza, y en qué pedazo: con menos, se vería cada vibración de la garganta. */
const STEP = 0.005;
const WINDOW = 0.02;

/** Deja pasar de `low` a `high` hertz. */
function band(samples, rate, low, high) {
  const [rise, fall] = [low, high].map((hertz) => Math.exp((-2 * Math.PI * hertz) / rate));
  let [slow, smooth] = [0, 0];
  return samples.map((sample) => {
    slow = sample + rise * (slow - sample);
    smooth += (1 - fall) * (sample - slow - smooth);
    return smooth;
  });
}

/** Con cuánta fuerza suena alrededor de cada momento. */
function strength(samples, rate, window = WINDOW) {
  const [step, half] = [Math.round(rate * STEP), Math.round((rate * window) / 2)];
  return Float32Array.from({ length: Math.ceil(samples.length / step) }, (_, at) => {
    const piece = samples.subarray(Math.max(0, at * step - half), at * step + half);
    return Math.sqrt(piece.reduce((sum, one) => sum + one * one, 0) / piece.length);
  });
}

/** Dónde empieza la primera vocal, en muestras. Las consonantes suenan más bajo, o más agudo. */
function vowel(samples, rate) {
  const levels = strength(band(band(samples, rate, 300, 2500), rate, 300, 2500), rate);
  const enough = 0.35 * Math.max(...levels);
  const top = levels.findIndex(
    (one, at) => one > enough && levels.subarray(at, at + 7).every((next) => next <= one),
  );
  const start = levels.subarray(0, top).findLastIndex((one) => one < levels[top] / 2) + 1;
  return start * Math.round(rate * STEP);
}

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

/** Una palabra recién dicha, lista: sin silencios, con la vocal en su lugar y a la misma fuerza que las demás. */
export function settle(said, rate) {
  const samples = band(said, rate, 70, rate);
  const levels = strength(samples, rate);
  const peak = Math.max(...levels);
  const loud = levels.filter((one) => one > peak / 6);
  const gain = LOUDNESS / Math.sqrt(loud.reduce((sum, one) => sum + one * one, 0) / loud.length);
  const size = Math.round(rate * STEP);
  const end = Math.min(samples.length, (levels.findLastIndex((one) => one > peak / 60) + 5) * size);
  const from = vowel(samples, rate) - Math.round(LEAD * rate);
  const word = new Float32Array(end - from);
  for (let at = Math.max(0, -from); at < word.length; at++) {
    const louder = samples[from + at] * gain;
    // Lo que se pasa se dobla de a poco, en vez de cortarse.
    word[at] = LOUDEST * Math.tanh(louder / LOUDEST);
  }
  const fade = (length, place) => {
    for (let at = 0; at < length; at++) word[place(at)] *= at / length;
  };
  fade(Math.round(0.008 * rate), (at) => at);
  fade(Math.round(0.02 * rate), (at) => word.length - 1 - at);
  return word;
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
