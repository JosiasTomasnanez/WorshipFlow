import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { Button } from "./ui/button";
import { Guard } from "./ui/guard";
import { endSplash } from "./ui/splash";
import "./styles.css";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Guard fallback={() => <Broken />}>
      <App />
    </Guard>
  </StrictMode>,
);
endSplash();

/** Lo último antes de una pantalla en blanco. Volver a abrir la app lo decide quien la usa. */
const Broken = () => (
  <main className="screen-pad mx-auto grid min-h-dvh max-w-md content-center gap-5">
    <h1 className="text-3xl font-bold tracking-tight">Algo falló en la app</h1>
    <p className="text-lg text-soft">
      Lo que tenías guardado sigue ahí. Volvé a abrirla para seguir.
    </p>
    <Button main onClick={() => location.replace(location.pathname)}>
      Volver a abrir
    </Button>
  </main>
);
