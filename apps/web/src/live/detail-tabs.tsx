import { useSyncExternalStore } from "react";
import { leader } from "../band/leader";
import { Segments } from "../ui/segments";
import type { Tab } from "./use-desk";

const nothing = () => () => {};

/** Alguien de la banda pidió manejar la música, y todavía no le contestaron. */
export const useWishes = () =>
  useSyncExternalStore(
    leader?.subscribe ?? nothing,
    () => leader?.host.guests.some(({ wishes }) => wishes) ?? false,
  );

interface DetailTabsProps {
  /** Es parte de un repertorio. */
  listed: boolean;
  /** Lo que está en escena no es una canción. */
  moment?: boolean;
  value: Tab;
  onChange: (tab: Tab) => void;
}

/** Lo que se puede consultar tocando el título. Con una canción suelta y sin banda, no hay entre qué elegir. */
export function DetailTabs({ listed, moment = false, value, onChange }: DetailTabsProps) {
  const wishes = useWishes();
  if (!listed && !leader) return null;
  return (
    <Segments<Tab>
      label="Qué se ve"
      options={[
        ...(listed ? [{ value: "list" as const, name: "Repertorio" }] : []),
        { value: "song", name: moment ? "Este momento" : "Esta canción" },
        ...(leader
          ? [{ value: "band" as const, name: "Banda", alert: wishes && "piden manejar" }]
          : []),
      ]}
      value={value}
      onChange={onChange}
    />
  );
}
