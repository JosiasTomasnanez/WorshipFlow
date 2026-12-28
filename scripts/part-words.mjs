// Lo que puede decir una voz guía, para que la app reconozca qué parte nombra. No es lo que dice nuestra voz: es lo
// que traen las canciones, casi siempre en inglés.

const spell = (sounds) => sounds.split(" ");
const NUMBERS = {
  es: spell("uno dos tres cuatro cinco seis"),
  en: spell("one two three four five six"),
};

/** Cómo se llama la parte en la app, y qué se oye. Con «#», también numerada. */
const PARTS = {
  es: {
    Intro: ["Intro", "Introducción"],
    "Verso #": ["Verso"],
    "Estrofa #": ["Estrofa"],
    "Pre-coro #": ["Pre coro", "Pre-coro"],
    "Coro #": ["Coro"],
    "Último coro": ["Último coro"],
    "Post-coro": ["Post coro", "Post-coro"],
    Estribillo: ["Estribillo"],
    "Puente #": ["Puente"],
    Interludio: ["Interludio"],
    Instrumental: ["Instrumental"],
    Solo: ["Solo"],
    Refrán: ["Refrán"],
    Vuelta: ["Vuelta"],
    Tag: ["Tag"],
    Vamp: ["Vamp"],
    Final: ["Final", "Outro", "Salida"],
    Espontáneo: ["Espontáneo"],
    Ministración: ["Ministración"],
    Oración: ["Oración"],
  },
  en: {
    Intro: ["Intro"],
    "Verso #": ["Verse"],
    "Pre-coro #": ["Pre-chorus", "Pre chorus"],
    "Coro #": ["Chorus"],
    "Último coro": ["Last chorus", "Final chorus"],
    "Post-coro": ["Post-chorus", "Post chorus"],
    "Puente #": ["Bridge"],
    Interludio: ["Interlude"],
    Instrumental: ["Instrumental"],
    Solo: ["Solo"],
    Estribillo: ["Refrain"],
    Vuelta: ["Turnaround", "Turn around"],
    Corte: ["Breakdown", "Break down"],
    Tag: ["Tag"],
    Vamp: ["Vamp"],
    Final: ["Outro", "Ending"],
    Espontáneo: ["Spontaneous"],
  },
};

/** Lo que también dice, y no es una parte: la cuenta y las indicaciones. */
const OTHERS = {
  es: [
    ["Uno, dos, tres, cuatro", "1, 2, 3, 4"],
    ["Dos, tres, cuatro", "2, 3, 4"],
    ["Tres, cuatro", "3, 4"],
    ["Uno, dos, tres", "1, 2, 3"],
    ["Uno, dos", "1, 2"],
    ...[["Suave"], ["Más suave"], ["Fuerte"], ["Todos"], ["Todos juntos"], ["Sube"], ["Baja"]],
    ...[["Crece"], ["Otra vez"], ["Una vez más"], ["Repetimos"], ["Solo voces"], ["Banda"]],
    ...[["Entra batería"], ["Batería"], ["Bajo"], ["Teclas"], ["Guitarra"], ["Piano"]],
    ...[["Prepárense"], ["Vamos"], ["Pausa"], ["Corte"], ["Despacio"], ["Adoración"]],
    ...[
      ["Solo guitarra"],
      ["Solo batería"],
      ["Solo piano"],
      ["Solo teclas"],
      ["Escuchen"],
      ["Espera", "Esperen"],
    ],
  ],
  en: [
    ["One, two, three, four", "1, 2, 3, 4"],
    ["Two, three, four", "2, 3, 4"],
    ["Three, four", "3, 4"],
    ["One, two, three", "1, 2, 3"],
    ["One, two", "1, 2"],
    ...[["All in"], ["Band in"], ["Drums in"], ["Build"], ["Slowly build"], ["Softly"]],
    ...[["Hold"], ["Hits"], ["Break"], ["Repeat"], ["One more time"], ["Big finish"]],
    ...[["Drums"], ["Bass"], ["Keys"], ["Keys only"], ["Guitar"], ["Vocals only"], ["Go"]],
    ...[["Worship freely"], ["Everybody"], ["Ready"], ["Here we go"], ["Down"], ["Half time"]],
  ],
};

/** Todas las frases de un idioma: qué parte es cada una, y todas las maneras de escribirla. */
export function phrasesIn(language) {
  const named = Object.entries(PARTS[language]).flatMap(([part, says]) => {
    const plain = { part: part.replace(" #", ""), says };
    if (!part.endsWith("#")) return [plain];
    const numbered = NUMBERS[language].map((word, index) => ({
      part: part.replace("#", `${index + 1}`),
      says: says.flatMap((one) => [`${one} ${word}`, `${one} ${index + 1}`]),
    }));
    return [plain, ...numbered];
  });
  return [...named, ...OTHERS[language].map((says) => ({ part: null, says }))];
}

/** El modelo no siempre pone el punto, ni la mayúscula. */
const written = (one) => [` ${one}.`, ` ${one}`, ` ${one.toLowerCase()}`];

/** Dicha de corrido, atrás del nombre viene la cuenta. */
const FROM_TWO = {
  es: [", 2, 3, 4", " 2 3 4", ", dos, tres, cuatro", ". Dos, tres, cuatro."],
  en: [", 2, 3, 4", " 2 3 4", ", two, three, four", ". Two, three, four."],
};
const FROM_THREE = {
  es: [", 3, 4", " 3 4", ", tres, cuatro"],
  en: [", 3, 4", " 3 4", ", three, four"],
};
/**
 * «Dos, tres, cuatro» puede ser la cuenta, o el número de la parte y el resto de la cuenta. Los versos van casi
 * siempre numerados y lo demás casi nunca: se entiende así.
 */
function counted(language, part, one) {
  const numbered = /^(Verso|Estrofa)/.test(part);
  const two = numbered ? [] : FROM_TWO[language];
  const three = part.endsWith(" 2") && !numbered ? [] : FROM_THREE[language];
  return [...two, ...three].map((count) => ` ${one}${count}`);
}

/** Corta un texto como lo hace el modelo: en pedacitos que se fueron juntando de a dos, primero los más comunes. */
export function cutter(pieces) {
  const known = new Map(pieces.map((piece, index) => [piece.toString("latin1"), index]));
  const inOne = (word) => {
    const parts = Array.from(Buffer.from(word).toString("latin1"));
    for (;;) {
      const pairs = parts.slice(1).map((part, at) => known.get(parts[at] + part) ?? Infinity);
      const first = Math.min(...pairs);
      if (first === Infinity || pairs.length === 0) return parts.map((part) => known.get(part));
      const at = pairs.indexOf(first);
      parts.splice(at, 2, parts[at] + parts[at + 1]);
    }
  };
  return (text) => text.match(/ ?\p{L}+| ?\d+| ?[^\s\p{L}\d]+/gu).flatMap(inOne);
}

/** Todas las maneras de escribir una frase, en pedacitos. */
export const waysOf = (language, { part, says }, cut) =>
  says.flatMap((one) => [...written(one), ...(part ? counted(language, part, one) : [])]).map(cut);
