import { useEffect, useState, useSyncExternalStore } from "react";
import { stayAwake } from "./awake";
import { Door } from "./door";
import { Follower } from "./follower";
import { keepName, myDevice, myName, myToken } from "./me";
import { Watch } from "./watch";

const nothing = () => () => {};

/** Lo que se abre en el navegador de cada músico: primero la puerta, y después lo que está sonando. */
export function BandPage() {
  const [follower, setFollower] = useState<Follower | null>(null);
  const [code, setCode] = useState(() => location.hash.slice(1));
  useSyncExternalStore(follower?.subscribe ?? nothing, () => follower?.version() ?? 0);
  useEffect(() => {
    // Escaneó otro código con esta página ya abierta.
    const change = () => {
      setCode(location.hash.slice(1));
      setFollower((now) => {
        now?.close();
        return null;
      });
    };
    addEventListener("hashchange", change);
    return () => removeEventListener("hashchange", change);
  }, []);

  const enter = (name: string, code: string) => {
    follower?.close();
    keepName(name);
    // Si el celu cierra la página para hacer lugar, al volver no hay que escribirlo de nuevo.
    history.replaceState(history.state, "", `#${code}`);
    setCode(code);
    stayAwake();
    const me = { token: myToken(), name, device: myDevice() };
    setFollower(new Follower(me, () => new WebSocket(`ws://${location.host}/?${code}`)));
  };
  if (!follower || follower.link === "refused") {
    return (
      <Door
        key={`${code} ${follower !== null}`}
        name={myName()}
        code={code}
        refused={follower !== null}
        onEnter={enter}
      />
    );
  }
  return <Watch follower={follower} />;
}
