// Avisa si la app no puede arrancar: porque el navegador es viejo o porque faltó bajar algo. Está escrito
// a la antigua, y va antes que todo lo demás, porque en esos casos la app ni siquiera corre.
(function () {
  // El programa más chico que usa las instrucciones que necesita el motor de audio.
  var engine = [
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253,
    15, 253, 98, 11,
  ];
  var modern =
    "noModule" in document.createElement("script") &&
    window.CSS &&
    CSS.supports &&
    CSS.supports("color", "oklch(0.5 0.1 200)") &&
    window.WebAssembly &&
    WebAssembly.validate(new Uint8Array(engine));

  if (modern) {
    // La entrada con el logo es para cuando se abre la app. Si la dirección ya dice una pantalla, están volviendo a
    // lo que hacían: que aparezca de una vez.
    if (!location.hash) document.documentElement.setAttribute("data-opening", "yes");
    // Un archivo que no bajó avisa con un error que solo se escucha de ida.
    window.addEventListener("error", missing, true);
    // Ya abierta, este cartel no puede aparecer nunca: taparía la pantalla en medio de una canción.
    window.addEventListener("load", enough);
  } else {
    say(
      window.shell
        ? "Para abrir la app, actualizá Chrome y Android System WebView desde Play Store."
        : "Este navegador es viejo y no puede abrir la app. Actualizá Chrome, Edge o Safari, o probá " +
            "desde otro equipo. En iPhone y iPad hace falta iOS 16.4 o más nuevo."
    );
  }

  function enough() {
    window.removeEventListener("error", missing, true);
  }

  function reload() {
    location.reload();
  }

  function missing(event) {
    if (event.target.tagName !== "SCRIPT" && event.target.rel !== "stylesheet") return;
    enough();
    var again = document.createElement("button");
    again.style.cssText =
      "display:block;margin-top:24px;padding:16px 24px;border:0;border-radius:12px;font:inherit;" +
      "background:#fff;color:#101215";
    again.textContent = "Probar de nuevo";
    again.onclick = function () {
      // Con internet se empieza de cero: lo guardado quedó incompleto, y lo que falta puede ser de una
      // versión que ya no está publicada.
      fetch("/sw.js", { cache: "no-store", signal: AbortSignal.timeout(5000) })
        .then(function (found) {
          return found.ok && navigator.serviceWorker.getRegistration();
        })
        .then(function (saved) {
          return saved && saved.unregister();
        })
        .then(reload, reload);
    };
    say("Falta bajar una parte de la app. Conectate a internet y probá de nuevo.").appendChild(again);
  }

  function say(text) {
    var notice = document.createElement("div");
    // Tapa todo: lo que haya llegado a aparecer abajo no va a funcionar. El segundo margen esquiva la
    // cámara de un iPhone, y un navegador que no lo entiende se queda con el primero.
    notice.style.cssText =
      "position:fixed;top:0;right:0;bottom:0;left:0;z-index:9;padding:24px;" +
      "padding:calc(24px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-right)) 24px " +
      "calc(24px + env(safe-area-inset-left));" +
      "font:20px/1.4 sans-serif;background:#101215;color:#fff";
    notice.textContent = text;
    if (document.body) document.body.appendChild(notice);
    else {
      document.addEventListener("DOMContentLoaded", function () {
        document.body.appendChild(notice);
      });
    }
    return notice;
  }
})();
