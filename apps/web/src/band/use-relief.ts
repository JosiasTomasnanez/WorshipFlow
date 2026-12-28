import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Program } from "../live/program";
import type { Address } from "./address";
import { keepAddress } from "./address";
import { Follower } from "./follower";
import { myName, myToken } from "./me";
import { Relief } from "./relief";
import { dial, useNear } from "./seek";

/** Lo que se le da a la conexión para avisarle al otro que se calle, antes de soltarla. En milisegundos. */
const GOODBYE = 1500;

const nothing = () => () => {};

/** Este equipo como respaldo de otro, si se lo pidieron. Sigue igual al pasar de canción. */
export function useRelief(program: Program) {
  const [relief, setRelief] = useState<Relief | null>(null);
  useSyncExternalStore(relief?.subscribe ?? nothing, () => relief?.version() ?? 0);
  useNear(relief !== null);
  const last = useRef<Relief | null>(null);
  last.current = relief;
  useEffect(() => () => last.current?.close(), []);
  useEffect(() => {
    if (!relief) return;
    const { follower } = relief;
    const back = () => document.visibilityState === "visible" && follower.hurry();
    document.addEventListener("visibilitychange", back);
    addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      removeEventListener("online", back);
    };
  }, [relief]);

  /** Tiene que salir de un toque: también prende el sonido, para que después no haga falta nada más. */
  const follow = (address: Address) => {
    relief?.close();
    keepAddress(address);
    const me = { token: myToken(), name: myName(), device: "Respaldo" };
    const line = () => dial(address.host, address.code);
    const fresh: Relief = new Relief(new Follower(me, line), () => {
      setRelief((now) => (now === fresh ? null : now));
      setTimeout(() => fresh.close(), GOODBYE);
    });
    setRelief(fresh);
    program.open();
  };
  const unfollow = () => {
    relief?.close();
    setRelief(null);
  };
  return { relief, follow, unfollow };
}
