import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bring,
  type DriveFile,
  type Folder,
  invitation,
  look,
  missing,
  noteBrought,
  problemOf,
  readInvitation,
  readPasted,
  savedFolder,
  saveFolder,
} from "./drive";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const KEY = `AIza${"x".repeat(35)}`;
const folder: Folder = { id: ID, resource: "", key: KEY, name: "Canciones de júbilo" };
const idle = () => new AbortController().signal;

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("lo que se pega para conectar la carpeta", () => {
  it("el enlace de una carpeta, venga de donde venga", () => {
    const found = { kind: "folder", id: ID, resource: "" };
    for (const text of [
      `https://drive.google.com/drive/folders/${ID}`,
      `https://drive.google.com/drive/folders/${ID}?usp=sharing`,
      `https://drive.google.com/drive/u/1/folders/${ID}`,
      `https://drive.google.com/open?id=${ID}&usp=drive_fs`,
      `Mirá esto: https://drive.google.com/drive/folders/${ID}?usp=drive_link\ny avisame`,
    ]) {
      expect(readPasted(text), text).toEqual(found);
    }
    const old = `https://drive.google.com/drive/folders/${ID}?resourcekey=0-abcDEF_1&usp=sharing`;
    expect(readPasted(old)).toEqual({ ...found, resource: "0-abcDEF_1" });
  });

  it("lo que no sirve se distingue", () => {
    expect(readPasted(`https://drive.google.com/file/d/${ID}/view`)).toEqual({ kind: "file" });
    for (const text of [
      ...["", "hola", ID, "https://drive.google.com/drive/my-drive", "https://"],
      ...[
        `https://otro.com/drive/folders/${ID}`,
        `https://drive.google.com.otro.com/folders/${ID}`,
      ],
      "carpeta:cualquiercosa",
    ]) {
      expect(readPasted(text), text).toBeNull();
    }
  });

  it("la invitación lleva todo, y se la encuentra adentro de un mensaje", () => {
    const code = invitation(folder);
    expect(code).toMatch(/^[\w-]+$/);
    expect(readInvitation(code)).toEqual(folder);
    const invited = { kind: "invitation", folder };
    expect(readPasted(`Para vos.\ncarpeta:${code}`)).toEqual(invited);
    expect(readPasted(`Tomá: https://app.ejemplo/#conectar/${code}`)).toEqual(invited);
    // Cortada, o con cualquier cosa adentro.
    expect(readInvitation(code.slice(0, -9))).toBeNull();
    expect(readInvitation(invitation({ ...folder, id: "' or 1=1" }))).toBeNull();
    expect(readInvitation(invitation({ ...folder, name: "x".repeat(500) }))).toBeNull();
  });

  it("queda guardada, y si lo guardado no se entiende es como no tener ninguna", () => {
    expect(savedFolder()).toBeNull();
    saveFolder(folder);
    expect(savedFolder()).toEqual(folder);
    localStorage.setItem("carpeta", '{"id":3}');
    expect(savedFolder()).toBeNull();
  });
});

const json = (value: unknown) => new Response(JSON.stringify(value));
const zip = (id: string, name: string, extra = {}) => ({
  ...{ id, name, mimeType: "application/zip", size: "1000", md5Checksum: `suma de ${id}` },
  ...extra,
});

describe("mirar la carpeta", () => {
  it("junta los ZIP de todas las de adentro, en orden, y respeta los accesos directos", async () => {
    const inside: Record<string, unknown[]> = {
      [ID]: [
        zip("z", "Santo.zip"),
        { id: "sub", name: "Navidad", mimeType: "application/vnd.google-apps.folder" },
        { id: "t", name: "Lista.docx", mimeType: "application/msword" },
      ],
      sub: [
        zip("a", "alegre.zip"),
        {
          ...{ id: "directo", name: "Digno.zip", mimeType: "application/vnd.google-apps.shortcut" },
          shortcutDetails: {
            targetId: "d",
            targetMimeType: "application/zip",
            targetResourceKey: "0-k",
          },
        },
        // Una carpeta que se apunta a sí misma no puede dejarla dando vueltas.
        {
          ...{ id: "vuelta", name: "Volver", mimeType: "application/vnd.google-apps.shortcut" },
          shortcutDetails: { targetId: ID, targetMimeType: "application/vnd.google-apps.folder" },
        },
      ],
    };
    const asked: Request[] = [];
    vi.stubGlobal("fetch", async (address: string, options: RequestInit) => {
      const request = new Request(address, options);
      asked.push(request);
      const { pathname, searchParams } = new URL(address);
      if (pathname.endsWith(ID)) {
        return json({ name: "Canciones", mimeType: "application/vnd.google-apps.folder" });
      }
      const [, parent = ""] = /'([\w-]+)' in parents/.exec(searchParams.get("q") ?? "") ?? [];
      const all = inside[parent] ?? [];
      // De a dos por vez, como cuando son muchas.
      const from = Number(searchParams.get("pageToken") ?? 0);
      const more = from + 2 < all.length ? { nextPageToken: `${from + 2}` } : {};
      return json({ files: all.slice(from, from + 2), ...more });
    });
    const seen = await look({ ...folder, resource: "0-abc" }, idle());
    expect(seen.name).toBe("Canciones");
    expect(seen.files.map(({ id, resource, name }) => [id, resource, name])).toEqual([
      ["a", "", "alegre.zip"],
      ["d", "0-k", "Digno.zip"],
      ["z", "", "Santo.zip"],
    ]);
    expect(asked.every(({ headers }) => headers.get("X-Goog-Api-Key") === KEY)).toBe(true);
    // La llave no va en la dirección: quedaría anotada en el camino.
    expect(asked.some(({ url }) => url.includes(KEY))).toBe(false);
    expect(asked[0]?.headers.get("X-Goog-Drive-Resource-Keys")).toBe(`${ID}/0-abc`);
  });

  it("entiende por qué Google dice que no", async () => {
    const missingKey = '{"error":{"code":403,"message":"The request is missing a valid API key."}}';
    const badKey = '{"error":{"code":400,"details":[{"reason":"API_KEY_INVALID"}]}}';
    const off =
      '{"error":{"code":403,"message":"Google Drive API has not been used in project 1 before or it is disabled.","details":[{"reason":"SERVICE_DISABLED"}]}}';
    expect(problemOf(403, missingKey)).toBe("key");
    expect(problemOf(400, badKey)).toBe("key");
    expect(problemOf(403, '{"reason":"API_KEY_SERVICE_BLOCKED"}')).toBe("key");
    expect(problemOf(403, off)).toBe("asleep");
    expect(problemOf(404, '{"error":{"message":"File not found: ."}}')).toBe("private");
    expect(problemOf(403, '{"reason":"downloadQuotaExceeded"}')).toBe("busy");
    expect(problemOf(403, '{"reason":"userRateLimitExceeded"}')).toBe("busy");
    expect(problemOf(503, "")).toBe("busy");
    expect(problemOf(400, "")).toBe("unknown");

    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(look(folder, idle())).rejects.toMatchObject({ problem: "offline" });
    // Compartieron un archivo, y no la carpeta.
    vi.stubGlobal("fetch", async () => json({ name: "a.zip", mimeType: "application/zip" }));
    await expect(look(folder, idle())).rejects.toMatchObject({ problem: "private" });
  });
});

/** Un archivo con bytes que se reconocen. */
const CONTENT = Uint8Array.from({ length: 5000 }, (_, at) => (at * 7) % 251);
const file: DriveFile = { id: "z", resource: "", name: "Santo.zip", size: 5000, mark: "m" };

/** Manda desde donde le pidan hasta `until`, y ahí se corta. */
function answer(request: Request, until: number, honest = true): Response {
  const from = honest
    ? Number(/bytes=(\d+)-/.exec(request.headers.get("Range") ?? "")?.[1] ?? 0)
    : 0;
  let at = from;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= CONTENT.length) controller.close();
      else if (at >= until) controller.error(new TypeError("network error"));
      else {
        controller.enqueue(CONTENT.slice(at, Math.min(at + 700, until)));
        at = Math.min(at + 700, until);
      }
    },
  });
  const headers = { "Content-Length": `${CONTENT.length - from}` };
  return new Response(body, { status: from > 0 ? 206 : 200, headers });
}

describe("bajar un ZIP", () => {
  const down = async (
    answers: ((request: Request, signal: AbortSignal) => Response)[],
    signal = idle(),
  ) => {
    vi.useFakeTimers();
    const asked: string[] = [];
    const parts: number[] = [];
    vi.stubGlobal("fetch", async (address: string, { signal: leave, ...options }: RequestInit) => {
      const request = new Request(address, options);
      asked.push(request.headers.get("Range") ?? "todo");
      const next = answers.shift();
      if (!next) throw new TypeError("Failed to fetch");
      return next(request, leave as AbortSignal);
    });
    let over = false;
    const whole = bring(file, KEY, { signal, onProgress: (part) => parts.push(part) }).finally(
      () => {
        over = true;
      },
    );
    whole.catch(() => {});
    while (!over) await vi.advanceTimersByTimeAsync(200);
    return { asked, parts, whole };
  };
  const same = async (brought: File) => {
    expect(new Uint8Array(await brought.arrayBuffer())).toEqual(CONTENT);
    expect(brought.name).toBe("Santo.zip");
  };

  it("si se corta sigue por donde iba, y llega igual", async () => {
    const cut = [1500, 1500, 4000, 9999].map(
      (until) => (request: Request) => answer(request, until),
    );
    const { asked, parts, whole } = await down(cut);
    await same(await whole);
    expect(asked).toEqual(["todo", "bytes=1500-", "bytes=1500-", "bytes=4000-"]);
    expect(parts.at(-1)).toBe(1);
    expect([...parts].sort((one, other) => one - other)).toEqual(parts);
  });

  it("si no lo dejan seguir por la mitad, empieza de nuevo y no mezcla", async () => {
    const { whole } = await down([
      (request) => answer(request, 2100),
      (request) => answer(request, 9999, false),
    ]);
    await same(await whole);
  });

  it("sin internet se da por vencida, y si la cancelan para enseguida", async () => {
    const { asked, whole } = await down([(request) => answer(request, 700)]);
    await expect(whole).rejects.toMatchObject({ problem: "offline" });
    expect(asked.length).toBeGreaterThan(3);

    const leaving = new AbortController();
    const first = (request: Request) => {
      setTimeout(() => leaving.abort(new Error("se fue")), 600);
      return answer(request, 700);
    };
    const other = await down([first], leaving.signal);
    await expect(other.whole).rejects.toThrow("se fue");
    expect(other.asked.length).toBeLessThan(3);
  });

  it("si la conexión queda colgada, la pide de nuevo", async () => {
    const hung = (_: Request, signal: AbortSignal) => {
      const start = (body: ReadableStreamDefaultController) => {
        body.enqueue(CONTENT.slice(0, 900));
        signal.addEventListener("abort", () => body.error(signal.reason));
      };
      return new Response(new ReadableStream({ start }));
    };
    const { asked, whole } = await down([hung, (request) => answer(request, 9999)]);
    await same(await whole);
    expect(asked).toEqual(["todo", "bytes=900-"]);
  });

  it("si no la dejan bajar no insiste", async () => {
    const { asked, whole } = await down([() => new Response("{}", { status: 404 })]);
    await expect(whole).rejects.toMatchObject({ problem: "private" });
    expect(asked).toHaveLength(1);
  });
});

describe("cuáles faltan", () => {
  const other = { ...file, id: "o", name: "Digno.zip" };
  const none = () => false;

  it("las que se trajeron y siguen estando no se ofrecen", () => {
    expect(missing([file, other], new Set(), none)).toEqual([file, other]);
    noteBrought(file, ["una", "dos"]);
    expect(missing([file, other], new Set(["una", "dos", "tres"]), none)).toEqual([other]);
    // Borraron una, o la cambiaron por otra en la carpeta.
    expect(missing([file, other], new Set(["una"]), none)).toEqual([file, other]);
    const changed = { ...file, mark: "nueva" };
    expect(missing([changed], new Set(["una", "dos"]), none)).toEqual([changed]);
  });

  it("tampoco las que se cargaron a mano, ni la voz guía, que no trae canciones", () => {
    expect(missing([file, other], new Set(), ({ name }) => name === "Digno.zip")).toEqual([file]);
    noteBrought(file, []);
    expect(missing([file], new Set(), none)).toEqual([]);
  });
});
