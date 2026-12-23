// Avisa si el navegador es viejo. Está escrito a la antigua y aparte del resto porque en esos
// navegadores la app ni siquiera arranca.
(function () {
  var modern =
    "noModule" in document.createElement("script") &&
    window.CSS &&
    CSS.supports &&
    CSS.supports("color", "oklch(0.5 0.1 200)");
  if (modern) return;
  var notice = document.createElement("p");
  notice.style.cssText = "margin:24px;font:20px/1.4 sans-serif;max-width:28em";
  notice.textContent = window.shell
    ? "Para abrir la app, actualizá Chrome y Android System WebView desde Play Store."
    : "Este navegador es viejo y no puede abrir la app. Actualizá Chrome, Edge o Safari, o probá " +
      "desde otro equipo. En iPhone y iPad hace falta iOS 16.4 o más nuevo.";
  document.body.appendChild(notice);
})();
