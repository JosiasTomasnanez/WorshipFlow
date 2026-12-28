import { beforeEach, describe, expect, it, vi } from "vitest";
import { Shelf } from "./store";

/** Lo guardado: cada estante con sus cosas. */
const disk = new Map<string, Map<string, unknown>>();
/** Si el próximo guardado tiene que fallar. */
let full = false;

/** Un pedido se contesta después, como en el navegador. */
function request<T>(answer: () => T) {
  const asked = { result: undefined as T | undefined, onsuccess() {}, onerror() {} };
  setTimeout(() => {
    asked.result = answer();
    asked.onsuccess();
  });
  return asked;
}

const shelf = (name: string) => {
  const items = disk.get(name) as Map<string, unknown>;
  return {
    get: (id: string) => request(() => structuredClone(items.get(id))),
    getAll: () => request(() => structuredClone([...items.values()])),
    put: (item: { id: string }) => items.set(item.id, structuredClone(item)),
    delete: (id: string) => items.delete(id),
  };
};

vi.stubGlobal("indexedDB", {
  open: () =>
    request(() => ({
      version: 1,
      objectStoreNames: { contains: () => true },
      close() {},
      transaction: () => {
        const work = {
          objectStore: shelf,
          commit() {},
          oncomplete() {},
          onabort() {},
          error: null,
        };
        const failed = full;
        setTimeout(() => (failed ? work.onabort() : work.oncomplete()));
        return work;
      },
    })),
});

interface Song {
  id: string;
  title: string;
  manner?: number;
}

const byTitle = (all: readonly Song[]) =>
  all.toSorted((one, other) => one.title.localeCompare(other.title));
let songs: Shelf<Song>;

beforeEach(async () => {
  full = false;
  for (const name of ["canciones", "dibujos", "repertorios"]) disk.set(name, new Map());
  songs = new Shelf<Song>("canciones", byTitle);
  await songs.put({ id: "b", title: "Beta" });
  await songs.put({ id: "a", title: "Alfa" });
});

describe("lo guardado", () => {
  it("la lista queda sabida después de leerla, y al día con cada cambio", async () => {
    expect(songs.known).toBeNull();
    await songs.all();
    expect(songs.known?.map(({ id }) => id)).toEqual(["a", "b"]);
    await songs.put({ id: "a", title: "Zeta" });
    expect(songs.known?.map(({ title }) => title)).toEqual(["Beta", "Zeta"]);
    await songs.remove("b");
    expect(songs.known?.map(({ title }) => title)).toEqual(["Zeta"]);
  });

  it("dos cambios a la vez se hacen los dos", async () => {
    await Promise.all([
      songs.change("a", (now) => ({ ...now, title: "Otro nombre" })),
      songs.change("a", (now) => ({ ...now, manner: -2 })),
    ]);
    expect(await songs.find("a")).toEqual({ id: "a", title: "Otro nombre", manner: -2 });
  });

  it("si mientras tanto la borraron, no vuelve a aparecer", async () => {
    await songs.remove("a");
    await songs.change("a", (now) => ({ ...now, manner: -2 }));
    expect(await songs.find("a")).toBeNull();
  });

  it("si un cambio no se pudo guardar se avisa, y el que sigue se hace igual", async () => {
    full = true;
    const failed = songs.change("a", (now) => ({ ...now, manner: 1 }));
    await expect(failed).rejects.toBeNull();
    full = false;
    await songs.change("b", (now) => ({ ...now, manner: 2 }));
    expect(await songs.find("b")).toMatchObject({ manner: 2 });
  });

  it("el que mira se entera de cada cosa, cuando ya está guardada", async () => {
    const seen: (readonly string[] | undefined)[] = [];
    await songs.all();
    songs.watch(() => seen.push(songs.known?.map(({ title }) => title)));
    await songs.put({ id: "c", title: "Gama" });
    await songs.remove("a");
    expect(seen).toEqual([
      ["Alfa", "Beta", "Gama"],
      ["Beta", "Gama"],
    ]);
  });
});
