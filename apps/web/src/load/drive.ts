/**
 * Una carpeta de Google Drive compartida por enlace. Con eso alcanza para leerla, sin que nadie entre con su cuenta:
 * lo único que pide Google es una llave, que dice qué proyecto pregunta. Solo se lee, nunca se sube nada.
 */
import { recall, remember } from "../ui/memory";
import { Unreached } from "./batches";
import { isWholeZip } from "./collect";

const HOME = "https://www.googleapis.com/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";

export interface Folder {
  id: string;
  /** Las carpetas compartidas hace años piden además esto, que viene en su enlace. */
  resource: string;
  key: string;
  name: string;
}

/** Un ZIP de la carpeta. */
export interface DriveFile {
  id: string;
  resource: string;
  name: string;
  size: number;
  /** Cambia si lo reemplazan por otro. */
  mark: string;
}

export type DriveProblem =
  | "offline"
  /** La llave no es, o no la dejan usar para esto. */
  | "key"
  /** La llave es buena, pero en su proyecto falta habilitar Drive. */
  | "asleep"
  /** No existe, o no la compartieron por enlace. */
  | "private"
  /** Bajaron mucho ese archivo hoy, o hay demasiados pedidos. */
  | "busy"
  | "unknown";

export class DriveError extends Unreached {
  readonly problem: DriveProblem;

  constructor(problem: DriveProblem) {
    super(`carpeta: ${problem}`, problem === "offline");
    this.problem = problem;
  }
}

const ID = /^[\w-]{10,120}$/;
const KEY = /^[\w.-]{20,200}$/;
const RESOURCE = /^[\w-]{0,120}$/;
const LONGEST_NAME = 200;
export const isKey = (text: string) => KEY.test(text);

/** La de la app, si quien la compila le puso una: así nadie tiene que conseguirla. Vacía si no. */
const BUILT: unknown = import.meta.env.VITE_DRIVE_KEY;
export const OWN_KEY = typeof BUILT === "string" && isKey(BUILT) ? BUILT : "";

const folderOf = (value: unknown): Folder | null => {
  if (typeof value !== "object" || value === null) return null;
  const { id, resource, key, name } = value as Record<string, unknown>;
  const right =
    typeof id === "string" &&
    ID.test(id) &&
    typeof key === "string" &&
    KEY.test(key) &&
    typeof resource === "string" &&
    RESOURCE.test(resource) &&
    typeof name === "string" &&
    name.length <= LONGEST_NAME;
  return right ? { id, resource, key, name } : null;
};

const PLACE = "carpeta";
export const savedFolder = () => folderOf(recall(PLACE));
export const saveFolder = (folder: Folder | null) => remember(PLACE, folder);

/** Lo que pegaron: el enlace de una carpeta, o la invitación que manda otro equipo. */
export type Pasted =
  | { kind: "folder"; id: string; resource: string }
  | { kind: "invitation"; folder: Folder }
  /** Es de Drive, pero de un archivo suelto. */
  | { kind: "file" }
  | null;

function addressIn(text: string): URL | null {
  try {
    return new URL(/https?:\/\/\S+/.exec(text)?.[0] ?? "");
  } catch {
    return null;
  }
}

export function readPasted(text: string): Pasted {
  const invited = /(?:#conectar\/|\bcarpeta:)([\w-]+)/.exec(text)?.[1];
  if (invited) {
    const folder = readInvitation(invited);
    return folder && { kind: "invitation", folder };
  }
  const address = addressIn(text);
  if (!address) return null;
  const { hostname, pathname, searchParams } = address;
  if (!/^(?:drive|docs)\.google\.com$/.test(hostname)) return null;
  if (/\/file\/d\//.test(pathname)) return { kind: "file" };
  const id = /\/folders\/([\w-]+)/.exec(pathname)?.[1] ?? searchParams.get("id") ?? "";
  const resource = searchParams.get("resourcekey") ?? "";
  return ID.test(id) && RESOURCE.test(resource) ? { kind: "folder", id, resource } : null;
}

/** Con esto otro equipo se conecta a la misma, sin escribir nada. */
export function invitation({ id, resource, key, name }: Folder): string {
  const bytes = new TextEncoder().encode(JSON.stringify([id, resource, key, name]));
  const letters = btoa(String.fromCharCode(...bytes));
  return letters.replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function readInvitation(text: string): Folder | null {
  try {
    const letters = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
    const [id, resource, key, name] = JSON.parse(new TextDecoder().decode(bytes));
    return folderOf({ id, resource, key, name });
  } catch {
    return null;
  }
}

interface Asking {
  key: string;
  /** Los de las carpetas y archivos que se nombran, los que tengan. */
  resources?: readonly Pick<DriveFile, "id" | "resource">[];
  from?: number;
  signal: AbortSignal;
}

/** Un pedido solo, sin insistir. */
async function ask(address: string, { key, resources = [], from = 0, signal }: Asking) {
  const also = resources.filter(({ resource }) => resource);
  const headers = {
    "X-Goog-Api-Key": key,
    ...(from > 0 && { Range: `bytes=${from}-` }),
    ...(also.length > 0 && {
      "X-Goog-Drive-Resource-Keys": also.map(({ id, resource }) => `${id}/${resource}`).join(),
    }),
  };
  const response = await fetch(`${HOME}${address}`, {
    ...{ headers, signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" },
  } as RequestInit).catch((error) => {
    signal.throwIfAborted();
    throw error instanceof TypeError ? new DriveError("offline") : error;
  });
  if (!response.ok) throw new DriveError(problemOf(response.status, await response.text()));
  return response;
}

/** Google contesta en inglés y con varios motivos para un mismo número. */
export function problemOf(status: number, body: string): DriveProblem {
  if (/SERVICE_DISABLED|accessNotConfigured/.test(body)) return "asleep";
  if (/API_KEY_|API key/i.test(body)) return "key";
  if (status === 429 || status >= 500 || /[Ll]imitExceeded|[Qq]uotaExceeded/.test(body))
    return "busy";
  return status === 401 || status === 403 || status === 404 ? "private" : "unknown";
}

/** Cuánto se espera antes de volver a pedir, en milisegundos. El wifi suele volver enseguida. */
const WAITS = [1000, 3000, 8000, 15_000];

const pause = (length: number, signal: AbortSignal) =>
  new Promise<void>((done, reject) => {
    const timer = setTimeout(done, length);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const passes = (error: unknown) =>
  error instanceof DriveError && (error.problem === "offline" || error.problem === "busy");

interface Entry {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  md5Checksum?: string;
  modifiedTime?: string;
  resourceKey?: string;
  shortcutDetails?: { targetId?: string; targetMimeType?: string; targetResourceKey?: string };
}

/** Una carpeta con más que esto adentro no es de canciones. */
const MOST_FOLDERS = 200;
const AT_ONCE = 5;
const DETAILS = "id,name,mimeType,size,md5Checksum,modifiedTime,resourceKey,shortcutDetails";

/** Cómo se llama la carpeta y qué ZIP tiene, también en las que haya adentro. */
export async function look(
  folder: Pick<Folder, "id" | "resource" | "key">,
  signal: AbortSignal,
): Promise<{ name: string; files: DriveFile[] }> {
  const { key } = folder;
  const own = `/${folder.id}?fields=name,mimeType&supportsAllDrives=true`;
  const { name, mimeType } = await (await ask(own, { key, resources: [folder], signal })).json();
  if (mimeType !== FOLDER) throw new DriveError("private");
  const files = new Map<string, DriveFile>();
  const seen = new Set([folder.id]);
  let level: Pick<DriveFile, "id" | "resource">[] = [folder];
  while (level.length > 0) {
    const next: typeof level = [];
    for (let at = 0; at < level.length; at += AT_ONCE) {
      const some = level.slice(at, at + AT_ONCE);
      const inside = await Promise.all(some.map((one) => contents(one, key, signal)));
      for (const entry of inside.flat()) {
        const { id, resource, kind } = pointed(entry);
        if (kind === FOLDER && !seen.has(id) && seen.size < MOST_FOLDERS) {
          seen.add(id);
          next.push({ id, resource });
        }
        const zip = kind !== FOLDER && isWholeZip(entry.name);
        // De un acceso directo no dice cuánto pesa: se averigua al bajarlo.
        if (zip)
          files.set(id, {
            id,
            resource,
            name: entry.name,
            size: Number(entry.size ?? 0),
            mark: markOf(entry),
          });
      }
    }
    level = next;
  }
  const order = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
  return {
    name: String(name).slice(0, LONGEST_NAME),
    files: [...files.values()].sort((one, other) => order.compare(one.name, other.name)),
  };
}

const markOf = ({ md5Checksum, size, modifiedTime }: Entry) =>
  md5Checksum ?? `${size ?? ""} ${modifiedTime ?? ""}`;

/** Un acceso directo es lo que hay del otro lado. */
function pointed({ id, mimeType, resourceKey, shortcutDetails }: Entry) {
  const away = mimeType === SHORTCUT ? shortcutDetails : undefined;
  return {
    id: away?.targetId ?? id,
    kind: away?.targetMimeType ?? mimeType,
    resource: (away ? away.targetResourceKey : resourceKey) ?? "",
  };
}

async function contents(
  folder: Pick<DriveFile, "id" | "resource">,
  key: string,
  signal: AbortSignal,
): Promise<Entry[]> {
  const all: Entry[] = [];
  let page = "";
  do {
    const query = new URLSearchParams({
      q: `'${folder.id}' in parents and trashed = false`,
      fields: `nextPageToken,files(${DETAILS})`,
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      ...(page && { pageToken: page }),
    });
    const answer = await (await ask(`?${query}`, { key, resources: [folder], signal })).json();
    all.push(...(answer.files ?? []));
    page = answer.nextPageToken ?? "";
  } while (page);
  return all;
}

/** Se juntan de a tantos bytes, y el navegador los puede dejar en el disco: enteros no entrarían en la memoria. */
const PIECE = 8 << 20;
/** Si en este tiempo no llega nada, la conexión quedó colgada: se pide de nuevo. En milisegundos. */
const HANGING = 20_000;

interface Bringing {
  signal: AbortSignal;
  /** De 0 a 1. */
  onProgress: (part: number) => void;
}

/** Baja un ZIP. Si se corta sigue por donde iba, y se da por vencida cuando ya no llega nada. */
export async function bring(
  { id, resource, name, size }: DriveFile,
  key: string,
  { signal, onProgress }: Bringing,
): Promise<File> {
  const pieces: Blob[] = [];
  let have = 0;
  let whole = size;
  for (let tries = 0; ; ) {
    const before = have;
    try {
      const attempt = new AbortController();
      const stop = () => attempt.abort(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      let watch: ReturnType<typeof setTimeout> | undefined;
      const alive = () => {
        clearTimeout(watch);
        watch = setTimeout(() => attempt.abort(new DriveError("offline")), HANGING);
      };
      alive();
      try {
        const address = `/${id}?alt=media&supportsAllDrives=true`;
        const response = await ask(address, {
          key,
          resources: [{ id, resource }],
          from: have,
          signal: attempt.signal,
        });
        if (have > 0 && response.status !== 206) {
          // No quiso seguir por la mitad: de nuevo desde el principio.
          pieces.length = 0;
          have = 0;
        }
        const coming = Number(response.headers.get("Content-Length") ?? 0);
        if (coming > 0) whole = have + coming;
        if (!response.body) throw new DriveError("unknown");
        await pour(
          response.body,
          (piece) => {
            pieces.push(piece);
            have += piece.size;
          },
          (loose) => {
            alive();
            onProgress(whole > 0 ? Math.min(1, (have + loose) / whole) : 0);
          },
        );
      } finally {
        clearTimeout(watch);
        signal.removeEventListener("abort", stop);
      }
      if (have >= whole) return new File(pieces, name, { type: "application/zip" });
      throw new DriveError("offline");
    } catch (error) {
      signal.throwIfAborted();
      const known = error instanceof DriveError ? error : new DriveError("offline");
      if (!passes(known)) throw known;
      if (have > before) tries = 0;
      const wait = WAITS[tries++];
      if (wait === undefined) throw known;
      await pause(wait, signal);
    }
  }
}

/** Junta lo que va llegando en pedazos grandes. Si se corta, lo que ya había llegado también se guarda. */
async function pour(
  body: ReadableStream<Uint8Array>,
  onPiece: (piece: Blob) => void,
  onSome: (loose: number) => void,
) {
  const reader = body.getReader();
  let loose: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const flush = () => {
    if (size > 0) onPiece(new Blob(loose));
    loose = [];
    size = 0;
  };
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      loose.push(next.value as Uint8Array<ArrayBuffer>);
      size += next.value.length;
      if (size >= PIECE) flush();
      onSome(size);
    }
  } finally {
    flush();
  }
}

/** Los que ya se trajeron: con qué contenido, y qué canciones salieron. */
type Brought = Record<string, { mark: string; songs: readonly string[] }>;
const BROUGHT = "traídas de la carpeta";

const brought = (): Brought => {
  const saved = recall(BROUGHT);
  return typeof saved === "object" && saved !== null ? (saved as Brought) : {};
};

export const noteBrought = ({ id, mark }: DriveFile, songs: readonly string[]) =>
  remember(BROUGHT, { ...brought(), [id]: { mark, songs } });

/** Los que faltan en este equipo. `here` son las canciones que hay, y `same` dice si un ZIP ya se cargó a mano. */
export function missing(
  files: readonly DriveFile[],
  here: ReadonlySet<string>,
  same: (file: DriveFile) => boolean,
): DriveFile[] {
  const already = brought();
  return files.filter((file) => {
    const one = already[file.id];
    const kept =
      one?.mark === file.mark &&
      Array.isArray(one.songs) &&
      one.songs.every((song) => here.has(song));
    return !kept && !same(file);
  });
}
