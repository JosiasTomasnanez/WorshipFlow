// Avisa si el navegador es viejo. Está escrito a la antigua y aparte del resto porque en esos
// navegadores la app ni siquiera arranca.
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
  if (modern) return;
  var notice = document.createElement("p");
  // Tapa todo: lo que haya llegado a aparecer abajo no va a funcionar.
  notice.style.cssText =
    "position:fixed;top:0;right:0;bottom:0;left:0;z-index:9;margin:0;padding:24px;" +
    "font:20px/1.4 sans-serif;background:#101215;color:#fff";
  notice.textContent = window.shell
    ? "Para abrir la app, actualizá Chrome y Android System WebView desde Play Store."
    : "Este navegador es viejo y no puede abrir la app. Actualizá Chrome, Edge o Safari, o probá " +
      "desde otro equipo. En iPhone y iPad hace falta iOS 16.4 o más nuevo.";
  document.body.appendChild(notice);
})();
