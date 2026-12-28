import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "../ui/button";
import { Guard } from "../ui/guard";
import { BandPage } from "./band-page";
import "../styles.css";

/** La página que el equipo que dirige les da a los demás. No es la app: no guarda nada, ni suena. */
createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Guard
      fallback={() => (
        <main className="screen-pad mx-auto grid min-h-dvh max-w-md content-center gap-5">
          <h1 className="text-3xl font-bold tracking-tight">Algo falló acá</h1>
          <p className="text-lg text-soft">En los demás equipos sigue todo igual.</p>
          <Button main onClick={() => location.reload()}>
            Volver a abrir
          </Button>
        </main>
      )}
    >
      <BandPage />
    </Guard>
  </StrictMode>,
);
