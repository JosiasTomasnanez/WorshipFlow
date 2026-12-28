/** Lo que queda guardado en este equipo. Las pistas van aparte, en archivos: están en `audio/storage.ts`. */

const NAME = "worshipflow";

const STORES = {
  canciones: { keyPath: "id" },
  /** El dibujo de cada pista. Ocupa bastante más que el resto, y solo hace falta para corregir algo. */
  dibujos: {},
  repertorios: { keyPath: "id" },
  /** Las palabras de la voz guía que grabó el equipo. */
  voz: { keyPath: "id" },
  /** El click propio. */
  golpes: { keyPath: "id" },
} satisfies Record<string, IDBObjectStoreParameters>;

export type Store = keyof typeof STORES;

const missing = (base: IDBDatabase) =>
  (Object.keys(STORES) as Store[]).filter((name) => !base.objectStoreNames.contains(name));

/**
 * Sin versión abre la que haya: si un día se vuelve a una app más vieja, las canciones siguen estando. Lo
 * que le falte a la que haya se agrega, sin tocar lo demás.
 */
const connect = (version?: number) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, version);
    request.onupgradeneeded = () => {
      const base = request.result;
      for (const name of missing(base)) base.createObjectStore(name, STORES[name]);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opened) return opened;
  const opening = connect().then((base) => {
    if (missing(base).length === 0) return base;
    base.close();
    return connect(base.version + 1);
  });
  const forget = () => {
    if (opened === opening) opened = null;
  };
  opening.then((base) => {
    // Otra ventana con una versión más nueva necesita que esta la suelte.
    base.onversionchange = () => {
      base.close();
      forget();
    };
    base.onclose = forget;
  }, forget);
  opened = opening;
  return opening;
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export async function read<T>(
  store: Store,
  ask: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return answer(ask((await open()).transaction(store).objectStore(store)));
}

type Change = (store: IDBObjectStore) => void;

/** Todo junto o nada. Hasta que no está en el disco no se da por guardado: pueden cerrar la app enseguida. */
async function write(changes: Partial<Record<Store, Change>>) {
  const stores = Object.entries(changes);
  const work = (await open()).transaction(
    stores.map(([name]) => name),
    "readwrite",
    { durability: "strict" },
  );
  for (const [name, change] of stores) change(work.objectStore(name));
  // Si la app se está cerrando, lo que no se pidió terminar se deshace.
  work.commit();
  await new Promise<void>((resolve, reject) => {
    work.oncomplete = () => resolve();
    work.onabort = () => reject(work.error);
  });
}

/** Cosas de un mismo tipo, cada una con su nombre interno. */
export class Shelf<T extends { id: string }> {
  readonly #store: Store;
  readonly #sorted: (all: readonly T[]) => readonly T[];
  /** La última lista completa, mientras nada haya cambiado: con ella la pantalla aparece ya entera. */
  #latest: readonly T[] | null = null;
  /** Cuántas veces se escribió: con dos cambios a la vez, no se sabe cómo quedó la lista. */
  #writes = 0;
  /** El último cambio que se pidió. El que sigue lo espera. */
  #last: Promise<unknown> = Promise.resolve();
  readonly #watchers = new Set<() => void>();

  constructor(store: Store, sorted: (all: readonly T[]) => readonly T[]) {
    this.#store = store;
    this.#sorted = sorted;
  }

  get known() {
    return this.#latest;
  }

  async all(): Promise<readonly T[]> {
    const turn = this.#writes;
    const found = this.#sorted(await read<T[]>(this.#store, (all) => all.getAll()));
    // Si mientras tanto se guardó algo, esto ya es viejo.
    if (turn === this.#writes) this.#latest = found;
    return found;
  }

  async find(id: string): Promise<T | null> {
    return (await read<T | undefined>(this.#store, (all) => all.get(id))) ?? null;
  }

  /** Se entera de cada cosa que se guarde o se borre, hasta que llame a lo que devuelve. */
  watch(watcher: () => void): () => void {
    this.#watchers.add(watcher);
    return () => this.#watchers.delete(watcher);
  }

  /** Cambia el que esté guardado en ese momento. Así, lo que se tocó en otro lado mientras tanto no se pierde. */
  change(id: string, change: (now: T) => T): Promise<void> {
    const next = this.#last.then(async () => {
      const now = await this.find(id);
      if (now) await this.put(change(now));
    });
    this.#last = next.catch(() => {});
    return next;
  }

  /** Uno nuevo, o el mismo cambiado. `also` es lo que hay que guardar con él, en otro lado. */
  put(item: T, also: Partial<Record<Store, Change>> = {}) {
    return this.#write(
      (all) => all.put(item),
      (all) =>
        all.some(({ id }) => id === item.id)
          ? all.map((one) => (one.id === item.id ? item : one))
          : [...all, item],
      also,
    );
  }

  remove(id: string, also: Partial<Record<Store, Change>> = {}) {
    return this.#write(
      (all) => all.delete(id),
      (all) => all.filter((one) => one.id !== id),
      also,
    );
  }

  /** Deja estos y ningún otro. */
  replace(items: readonly T[]) {
    return this.#write(
      (all) => {
        all.clear();
        for (const item of items) all.put(item);
      },
      () => items,
      {},
    );
  }

  /** `after` es cómo queda la lista, para no volver a leerla. */
  async #write(
    change: Change,
    after: (all: readonly T[]) => readonly T[],
    also: Partial<Record<Store, Change>>,
  ) {
    const before = this.#latest;
    const turn = ++this.#writes;
    this.#latest = null;
    await write({ [this.#store]: change, ...also });
    this.#latest = before && turn === this.#writes ? this.#sorted(after(before)) : null;
    for (const watcher of this.#watchers) watcher();
  }
}
