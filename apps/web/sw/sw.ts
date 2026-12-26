/**
 * Guarda la app entera para abrirla sin internet. El navegador lo corre aparte de la página, como
 * `/sw.js`. Lo arma `vite.config.ts`, que le agrega la lista de archivos.
 *
 * Cada versión tiene su lugar, y reemplaza a la anterior recién cuando está entera y no queda ninguna
 * ventana abierta: la app nunca cambia mientras se usa.
 */

/** Lo que hace falta para tocar, con la página primero. */
declare const FILES: readonly string[];
/** Lo que solo hace falta para armar una canción. Se guarda después, sin demorar ni frenar lo demás. */
declare const LATER: readonly string[];
/** Lo que casi nadie usa y pesa mucho. Se guarda la primera vez que hace falta. */
declare const SELDOM: readonly string[];
/** Cambia si cambia cualquiera de los archivos, o las cabeceras con las que llegan. */
declare const VERSION: string;

const worker = self as unknown as ServiceWorkerGlobalScope;
const OURS = "app-";
const CACHE = OURS + VERSION;

worker.addEventListener("install", (event) => event.waitUntil(save().then(inherit)));
// La primera vez la página se abrió sin esto. Si no se la toma, lo que pida después iría a internet, y si se
// cortó no lo encontraría: la app ya estaría diciendo que funciona sin conexión.
worker.addEventListener("activate", (event) =>
  event.waitUntil(Promise.all([forgetOthers(), worker.clients.claim()])),
);

// No se usa el camino corto, `addRoutes`. Según el código de Safari 27, al abrir la app desde su ícono no
// encontraría lo guardado e iría derecho a internet, y además nunca buscaría versiones nuevas.
worker.addEventListener("fetch", (event) => {
  const { method, mode, url } = event.request;
  const { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== location.origin) return;
  if (FILES.includes(pathname) || LATER.includes(pathname))
    event.respondWith(read(pathname, event.request));
  else if (SELDOM.includes(pathname)) event.respondWith(keep(event, pathname));
  // Cualquier otra dirección también abre la app.
  else if (mode === "navigate") event.respondWith(read("/", event.request));
});

// La app pregunta cada vez que se abre si está todo. Lo que falte se baja antes de contestar.
worker.addEventListener("message", (event) => {
  const answer = (whole: boolean) => event.ports[0]?.postMessage(whole);
  event.waitUntil(
    save()
      .then(
        () => answer(true),
        () => answer(false),
      )
      .then(() => save(LATER))
      // Si no se pudo, queda para la próxima vez que se abra.
      .catch(() => {}),
  );
});

/**
 * De a uno y con la página primero: si justo se publica otra versión, los que siguen ya no están y se
 * empieza de nuevo con la otra lista, en vez de guardar una mezcla.
 */
async function save(files = FILES) {
  const cache = await caches.open(CACHE);
  for (const address of files) {
    // Si antes se cortó, sigue desde ahí.
    if (await cache.match(address)) continue;
    // Derecho del servidor: la copia común del navegador puede traer las cabeceras de otra versión.
    const file = await fetch(address, { cache: files === FILES ? "reload" : "default" });
    // Hay servidores que, cuando un archivo ya no está, contestan con la página.
    const page = file.headers.get("content-type")?.startsWith("text/html") ?? false;
    if (!file.ok || page !== (address === "/")) throw new Error(`no se pudo bajar ${address}`);
    await cache.put(address, file);
  }
}

/** Lo pesado que no cambió se pasa de la versión anterior en vez de bajarlo otra vez. */
async function inherit() {
  const cache = await caches.open(CACHE);
  for (const address of [...LATER, ...SELDOM]) {
    const same = await caches.match(address);
    // Sin lugar, la app se guarda igual.
    if (same) await cache.put(address, same).catch(() => {});
  }
}

/** Lo trae y se lo queda para la próxima. Sigue aunque la página se canse de esperar. */
async function keep(event: FetchEvent, address: string) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(address, { ignoreVary: true });
  if (saved) return saved;
  const file = await fetch(address);
  // Sin lugar se usa igual, y la próxima vez se baja de nuevo.
  if (file.ok) event.waitUntil(cache.put(address, file.clone()).catch(() => {}));
  return file;
}

async function forgetOthers() {
  const names = await caches.keys();
  // Si se está guardando una más nueva, la suya también está en la lista. Cuando le toque, limpia ella.
  if (worker.registration.installing || worker.registration.waiting) return;
  const others = names.filter((name) => name.startsWith(OURS) && name !== CACHE);
  await Promise.all(others.map((name) => caches.delete(name)));
}

/** Lo guardado. Si al navegador se le perdió, quizás hay internet. */
async function read(address: string, request: Request) {
  const saved = await caches.match(address, { cacheName: CACHE, ignoreVary: true });
  return saved ?? fetch(request);
}
