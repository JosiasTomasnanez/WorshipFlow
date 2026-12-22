// Frena el commit de audio o de claves. Corre en CI y con `npm run check:repo`.
import { execFileSync } from "node:child_process";
import { closeSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";

const AUDIO_EXTENSIONS = new Set(
  ".wav .mp3 .m4a .mp4 .aac .flac .ogg .opus .aif .aiff .wma .zip .rar .7z .ltset .ltpkg .als .rpp".split(
    " ",
  ),
);

// Primeros bytes de cada formato: atrapa un audio aunque le cambien el nombre.
const AUDIO_SIGNATURES = [
  { name: "WAV", at: 8, bytes: "WAVE" },
  { name: "FLAC", at: 0, bytes: "fLaC" },
  { name: "OGG", at: 0, bytes: "OggS" },
  { name: "MP3", at: 0, bytes: "ID3" },
  { name: "M4A", at: 4, bytes: "ftyp" },
  { name: "AIFF", at: 8, bytes: "AIFF" },
  { name: "ZIP", at: 0, bytes: "PK\u0003\u0004" },
];

const SECRETS = [
  { name: "clave privada", pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/ },
  {
    name: "token de GitHub",
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  { name: "clave de AWS o R2", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "clave de API", pattern: /\bsk-[A-Za-z0-9_-]{32,}\b/ },
  {
    name: "credencial escrita en el código",
    pattern:
      /\b(?:api[_-]?token|api[_-]?key|secret(?:_access)?[_-]?key|password)\b["']?\s*[:=]\s*["'][A-Za-z0-9+/_-]{24,}["']/i,
  },
];

const SECRET_FILES = /(^|\/)(\.env(\.(?!example$)[^/]+)?|\.dev\.vars|[^/]+\.(pem|key|p12|pfx))$/;

const files = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  },
)
  .split("\0")
  .filter(Boolean);

const problems = [];

for (const file of files) {
  let size;
  try {
    size = statSync(file).size;
  } catch {
    continue; // Borrado en el disco pero todavía en el índice.
  }

  if (AUDIO_EXTENSIONS.has(path.extname(file).toLowerCase())) {
    problems.push(`${file}: parece una canción o un paquete de canciones`);
    continue;
  }
  if (SECRET_FILES.test(file)) {
    problems.push(`${file}: archivo de claves`);
    continue;
  }

  const head = Buffer.alloc(16);
  const handle = openSync(file, "r");
  readSync(handle, head, 0, 16, 0);
  closeSync(handle);
  const signature = AUDIO_SIGNATURES.find(
    ({ at, bytes }) => head.subarray(at, at + bytes.length).toString("latin1") === bytes,
  );
  if (signature) {
    problems.push(`${file}: por dentro es un ${signature.name}`);
    continue;
  }

  if (size > 2 * 1024 * 1024) {
    problems.push(`${file}: pesa ${(size / 1024 / 1024).toFixed(1)} MB`);
    continue;
  }

  const text = readFileSync(file, "utf8");
  for (const { name, pattern } of SECRETS) {
    if (pattern.test(text)) problems.push(`${file}: contiene una ${name}`);
  }
}

if (problems.length > 0) {
  console.error("Hay archivos que no pueden ir al repositorio:\n");
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Sin audio ni claves (${files.length} archivos revisados).`);
