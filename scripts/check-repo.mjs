// Frena el commit de audio o de claves. Corre en CI y con `npm run check:repo`.
import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AUDIO_EXTENSIONS = new Set(
  ".wav .mp3 .m4a .mp4 .aac .flac .ogg .opus .aif .aiff .wma .zip .rar .7z .ltset .ltpkg .als .rpp".split(
    " ",
  ),
);

// Primeros bytes de cada formato: atrapa un audio aunque le cambien el nombre.
const AUDIO_SIGNATURES = [
  { name: "WAV", pattern: /^.{8}WAVE/s },
  { name: "FLAC", pattern: /^fLaC/ },
  { name: "OGG", pattern: /^OggS/ },
  // Con etiqueta, o directamente con el primer bloque de sonido.
  { name: "MP3", pattern: /^(?:ID3|\xff[\xe2\xe3\xf2\xf3\xfa\xfb])/ },
  { name: "AAC", pattern: /^\xff[\xf0\xf1\xf8\xf9]/ },
  { name: "M4A", pattern: /^.{4}ftyp/s },
  { name: "AIFF", pattern: /^FORM.{4}AIF[FC]/s },
  { name: "ZIP", pattern: /^PK[^ -~]{2}/ },
  { name: "RAR", pattern: /^Rar!/ },
  { name: "7z", pattern: /^7z\xbc\xaf/ },
];

const SECRETS = [
  { name: "clave privada", pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/ },
  {
    name: "token de GitHub",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  { name: "clave de AWS o R2", pattern: /\bA(?:KIA|SIA)[0-9A-Z]{16}\b/ },
  { name: "clave de API", pattern: /\bsk-[A-Za-z0-9_-]{32,}/ },
];

/** Un nombre que anuncia una clave y el valor que le sigue, con comillas o sin ellas. */
const NAMED =
  /(?:token|secret|passw(?:or)?d|contrase(?:ñ|n)a|api[_-]?key|access[_-]?key|private[_-]?key|credential)[\w-]*["']?\s*[:=]\s*["'`]?([\w+/=.~-]{16,})/gi;
const BEARER = /\b(?:Bearer|Basic)\s+([\w+/=.~-]{16,})/g;

/** Las claves son letras y números al azar. Un nombre de variable, una ruta o una frase, no. */
const random = (value) =>
  /\d/.test(value) &&
  /[a-z]/i.test(value) &&
  new Set(value).size >= 10 &&
  !/[./]\w+[./]/.test(value);

/** Qué clave parece tener un texto. */
export function secretIn(text) {
  for (const { name, pattern } of SECRETS) if (pattern.test(text)) return name;
  for (const pattern of [NAMED, BEARER]) {
    for (const [, value] of text.matchAll(pattern)) {
      if (random(value)) return "credencial escrita en el código";
    }
  }
  return null;
}

/** Qué formato de audio o de paquete es, por sus primeros bytes. */
export function audioIn(head) {
  const start = head.subarray(0, 16).toString("latin1");
  return AUDIO_SIGNATURES.find(({ pattern }) => pattern.test(start))?.name ?? null;
}

const SECRET_FILES =
  /(^|\/)(\.env(\.(?!example$)[^/]+)?|\.dev\.vars|\.npmrc|[^/]+\.(pem|key|p12|pfx|jks|keystore))$/;

function problemWith(file) {
  let size;
  try {
    size = statSync(file).size;
  } catch {
    return null; // Borrado en el disco pero todavía en el índice.
  }
  if (AUDIO_EXTENSIONS.has(path.extname(file).toLowerCase())) {
    return "parece una canción o un paquete de canciones";
  }
  if (SECRET_FILES.test(file)) return "archivo de claves";

  const head = Buffer.alloc(16);
  const handle = openSync(file, "r");
  readSync(handle, head, 0, 16, 0);
  closeSync(handle);
  const audio = audioIn(head);
  if (audio) return `por dentro es un ${audio}`;
  if (size > 2 * 1024 * 1024) return `pesa ${(size / 1024 / 1024).toFixed(1)} MB`;

  const secret = secretIn(readFileSync(file, "utf8"));
  return secret && `contiene una ${secret}`;
}

function check() {
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\0")
    .filter(Boolean);
  const problems = files.flatMap((file) => {
    const problem = problemWith(file);
    return problem ? [`${file}: ${problem}`] : [];
  });
  if (problems.length > 0) {
    console.error("Hay archivos que no pueden ir al repositorio:\n");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`Sin audio ni claves (${files.length} archivos revisados).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) check();
