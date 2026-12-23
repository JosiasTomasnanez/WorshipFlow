import { type ComponentType, useSyncExternalStore } from "react";
import { About } from "./about";
import { AdjustScreen } from "./adjust/adjust-screen";
import { CheckScreen } from "./check/check-screen";
import { Home } from "./home/home";
import { DemoLive } from "./live/demo-live";
import { OwnLive, OwnParts } from "./live/own-live";
import { LoadScreen } from "./load/load-screen";

/** En la dirección, después de la barra va de qué canción es: `#tocar/1a2b3c4d`. */
const SCREENS: Record<string, ComponentType<{ id: string }>> = {
  cargar: LoadScreen,
  tocar: OwnLive,
  ajustar: AdjustScreen,
  partes: OwnParts,
  prueba: CheckScreen,
  pianista: DemoLive,
  acerca: About,
};

const subscribe = (listener: () => void) => {
  addEventListener("hashchange", listener);
  return () => removeEventListener("hashchange", listener);
};

export function App() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [name = "", id = ""] = hash.slice(1).split("/");
  const Screen = SCREENS[name] ?? Home;
  // Con otra canción es otra pantalla: de la anterior no puede quedar nada.
  return <Screen key={hash} id={id} />;
}
