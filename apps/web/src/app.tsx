import { type ComponentType, useSyncExternalStore } from "react";
import { About } from "./about";
import { CheckScreen } from "./check/check-screen";
import { Home } from "./home";
import { DemoLive } from "./live/demo-live";

const SCREENS: Record<string, ComponentType> = {
  "": Home,
  "#prueba": CheckScreen,
  "#pianista": DemoLive,
  "#acerca": About,
};

const subscribe = (listener: () => void) => {
  addEventListener("hashchange", listener);
  return () => removeEventListener("hashchange", listener);
};

export function App() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const Screen = SCREENS[hash] ?? Home;
  return <Screen />;
}
