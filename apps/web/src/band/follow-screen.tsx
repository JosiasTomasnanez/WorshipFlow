import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BackLink } from "../ui/back-link";
import { PANEL, Page, Title } from "../ui/page";
import { useWakeLock } from "../ui/use-wake-lock";
import { type Address, keepAddress, lastAddress } from "./address";
import { Follower } from "./follower";
import { JoinForm } from "./join-form";
import { leader } from "./leader";
import { myDevice, myName, myToken } from "./me";
import { dial, seek, useNear } from "./seek";
import { Watch } from "./watch";

const BAND = "#banda";
/** Vuelve a la de la banda: así pasa de una a otra para el lado que corresponde. */
export const FOLLOW = "#seguir//banda";

/** Cada cuánto se lo busca de nuevo, si no contesta. En milisegundos. */
const LOOK_AGAIN = 6000;

const nothing = () => () => {};

/**
 * Lo mismo que ve en su navegador quien no tiene la app, pero sin salir de ella. Sigue al último que se eligió: si el
 * sistema cierra la app para hacer lugar, al volver está todo como estaba.
 */
export function FollowScreen() {
  const [address, setAddress] = useState(lastAddress);
  const [follower, setFollower] = useState<Follower | null>(null);
  useSyncExternalStore(follower?.subscribe ?? nothing, () => follower?.version() ?? 0);
  /** Al que dirige le pueden haber cambiado la dirección. */
  const host = useRef(address.host);
  useNear();
  useWakeLock(true);
  useEffect(() => {
    if (!leader || !address.host) return;
    host.current = address.host;
    const me = { token: myToken(), name: myName(), device: myDevice() };
    const fresh = new Follower(me, () => dial(host.current, address.code));
    setFollower(fresh);
    return () => fresh.close();
  }, [address]);

  const link = follower?.link;
  const out = link === "refused" || link === "moved" ? link : undefined;
  const missing = link === "joining" || link === "lost";
  useEffect(() => {
    if (!missing) return;
    let gone = false;
    const timer = setInterval(async () => {
      const found = await seek(address.code, { sure: true });
      if (gone || !("host" in found)) return;
      host.current = found.host;
      keepAddress({ ...address, host: found.host });
    }, LOOK_AGAIN);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [missing, address]);

  const enter = (next: Address) => {
    keepAddress(next);
    // Aunque sea el mismo que antes, se prueba de nuevo.
    setAddress({ ...next });
  };
  if (follower && !out) {
    return <Watch follower={follower} onLeave={() => location.replace(BAND)} />;
  }
  return (
    <Page tone="ready" back={<BackLink href={BAND}>Banda conectada</BackLink>}>
      <Title>Entrar a la banda</Title>
      <section className={`${PANEL} max-w-md`}>
        <JoinForm
          problem={
            out === "refused"
              ? "Ese código no es, o lo cambiaron. Fijate cuál muestra ahora el equipo que dirige."
              : out &&
                "Este equipo entró también desde otra ventana. Para seguir en esta, entrá de nuevo."
          }
          onEnter={enter}
        >
          Entrar
        </JoinForm>
      </section>
    </Page>
  );
}
