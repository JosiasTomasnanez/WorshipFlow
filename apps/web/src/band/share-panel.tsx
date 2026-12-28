import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "../ui/button";
import { PANEL } from "../ui/page";
import { Sheet } from "../ui/sheet";
import { ON_DESK } from "../ui/shell";
import { Switch } from "../ui/switch";
import type { Leader } from "./leader";
import { Qr } from "./qr";

/** Cada cuánto se mira si el equipo se conectó a otra red, en milisegundos. */
const LOOK_AGAIN = 2000;

/** El sistema que pregunta antes de dejar que un programa atienda a otros equipos. */
const ASKS = ON_DESK && /Windows|Mac/.exec(navigator.userAgent)?.[0];

/** Se entera si el equipo se conecta a otra red. */
function useAddresses(leader: Leader) {
  useSyncExternalStore(leader.subscribe, leader.version);
  useEffect(() => {
    leader.refresh();
    const timer = setInterval(leader.refresh, LOOK_AGAIN);
    return () => clearInterval(timer);
  }, [leader]);
}

/** Compartir la pantalla con la banda: cómo entran los demás, quiénes están y quién puede manejar. */
export function SharePanel({ leader }: { leader: Leader }) {
  useAddresses(leader);
  const { on, failed, addresses } = leader;
  const [address, ...others] = addresses;
  // Con gente adentro, lo que se viene a buscar es a quién dejar manejar. Una vez abierto no se mueve.
  const [peopled] = useState(() => leader.host.guests.length > 0);
  const door = address ? <Door leader={leader} address={address} others={others} /> : <NoNetwork />;
  return (
    <div className="space-y-6">
      <div>
        <Switch label="Compartir por el wifi" on={on} onChange={(next) => leader.share(next)} />
        {!on && (
          <p className="mt-1 max-w-prose text-soft text-pretty">
            Los demás ven la letra, los acordes y la parte que viene, al mismo tiempo que vos.
            Entran con esta app o con el navegador del celu, sin instalar nada. El sonido sale solo
            de este equipo.
          </p>
        )}
        {failed && (
          <div className="mt-3">
            <Failed />
          </div>
        )}
      </div>
      {on && !peopled && door}
      {on && <Guests leader={leader} />}
      {on && peopled && door}
    </div>
  );
}

const NoNetwork = () => (
  <section role="status" data-tone="careful" className={PANEL}>
    <h2 className="text-xl font-bold tracking-tight text-bright">
      {ON_DESK ? "Esta compu no tiene red" : "Este equipo no tiene wifi"}
    </h2>
    <p className="mt-2 text-soft text-pretty">
      {ON_DESK
        ? "Conectala a la misma que los demás, por wifi o con un cable. Si no hay ninguno, prendé la «Zona wifi» de un celu y conéctense todos ahí. No hace falta internet."
        : "Conectalo al mismo que los demás. Si no hay ninguno, prendé la «Zona wifi» en los ajustes de este celu y que se conecten ahí. No hace falta internet."}
    </p>
  </section>
);

interface DoorProps {
  leader: Leader;
  address: string;
  others: readonly string[];
}

/** Por dónde entra otro equipo que tiene la app. */
export function AppDoor({ leader }: { leader: Leader }) {
  useAddresses(leader);
  const [address, ...others] = leader.addresses;
  if (leader.failed) return <Failed />;
  if (!leader.on) return null;
  if (!address) return <NoNetwork />;
  return (
    <section aria-label="Cómo entra el otro equipo" className={`${PANEL} grid gap-4`}>
      <p className="text-lg leading-snug text-pretty">
        En el otro equipo, entrá a «Cargar», tocá «De otro equipo por el wifi» y escribí este
        código, o escanealo desde ahí:
      </p>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-5">
        <Code>{leader.code}</Code>
        <Qr address={`http://${address}/#${leader.code}`} />
      </div>
      <Fallback address={address} others={others}>
        Si no lo encuentra, escribí también la dirección:
      </Fallback>
      {ASKS && <Asks />}
    </section>
  );
}

const Code = ({ children }: { children: string }) => (
  <p className="font-mono text-6xl leading-none font-semibold tracking-[0.12em]">{children}</p>
);

interface FallbackProps {
  address: string;
  others: readonly string[];
  children: string;
}

const Fallback = ({ address, others, children }: FallbackProps) => (
  <div>
    <p className="text-soft text-pretty">{children}</p>
    <p className="mt-1 font-mono text-xl font-semibold tracking-tight select-text sm:text-2xl">
      {address}
    </p>
    {others.length > 0 && (
      <p className="mt-2 max-w-prose text-sm text-soft text-pretty">
        {`Si no llega, probá con ${others.join(" o con ")}.`}
      </p>
    )}
  </div>
);

const Asks = () => (
  <p className="text-soft text-pretty">
    {`La primera vez, ${ASKS} puede preguntar si WorshipFlow puede usar la red. Decile que sí: si no, a los demás no les abre.`}
  </p>
);

const Failed = () => (
  <p role="alert" data-tone="careful" className="text-bright">
    {ON_DESK
      ? "No se puede compartir desde acá. Si WorshipFlow quedó abierto en otra ventana, compartí desde esa. Si no, cerralo, abrilo de nuevo y probá otra vez."
      : "Este equipo no dejó compartir. Cerrá la app, abrila de nuevo y probá otra vez."}
  </p>
);

function Door({ leader, address, others }: DoorProps) {
  const { code } = leader;
  return (
    <section aria-label="Cómo entran los demás" className={`${PANEL} space-y-5`}>
      <p className="text-lg leading-snug text-pretty">
        Que se conecten al mismo wifi que este equipo. Después:
      </p>
      <div className="grid gap-6 sm:grid-cols-2">
        <Way title="Si tienen la app">
          <p className="text-soft text-pretty">
            Entran a «Banda conectada» y escriben este código, o lo escanean desde ahí.
          </p>
          <div className="mt-4">
            <Code>{code}</Code>
          </div>
        </Way>
        <Way title="Si no la tienen">
          <p className="mb-4 text-soft text-pretty">
            Apuntan la cámara del celu acá y abren el link.
          </p>
          <Qr address={`http://${address}/#${code}`} />
        </Way>
      </div>
      <Fallback address={address} others={others}>
        Sin cámara, se escribe en el navegador esta dirección, y después el código:
      </Fallback>
      {ASKS && leader.host.guests.length === 0 && <Asks />}
      <p className="text-soft text-pretty">
        Para una tele o un proyector, abrilo en esa compu y elegí «Letra para la gente» o «Letra
        para los coristas».
      </p>
    </section>
  );
}

const Way = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <h3 className="mb-1 font-semibold">{title}</h3>
    {children}
  </div>
);

function Guests({ leader }: { leader: Leader }) {
  const { host } = leader;
  const { guests } = host;
  return (
    <section aria-label="Quiénes están" className="space-y-3">
      <h2 className="text-xl font-bold tracking-tight">
        {guests.length === 0
          ? "Todavía no entró nadie"
          : guests.length === 1
            ? "Hay 1 mirando"
            : `Hay ${guests.length} mirando`}
      </h2>
      {guests.length > 0 && (
        <>
          <p className="max-w-prose text-soft text-pretty">
            Prendé el de quien pueda manejar la música y la mezcla desde su equipo, por ejemplo el
            director o quien está en el sonido.
          </p>
          <ul className="grid gap-2">
            {guests.map(({ id, token, name, device, may, wishes }) => (
              <li
                key={id}
                data-tone={wishes ? "careful" : "ready"}
                className={`rounded-2xl px-4 py-1 inset-ring ${wishes ? "inset-ring-bright" : "inset-ring-line"}`}
              >
                <Switch
                  label={name || device}
                  detail={wishes ? "pide manejar" : may ? "puede manejar" : name && device}
                  on={may}
                  onChange={(next) => host.allow(token, next)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      <Button onClick={() => leader.renew()} className="min-h-12! w-full text-base!">
        Cambiar el código
      </Button>
      <p className="text-sm text-soft">Salen todos, y entran de nuevo los que tengan el nuevo.</p>
    </section>
  );
}

interface ShareSheetProps {
  leader: Leader;
  /** Para pasar a lo demás que se abre tocando el título. */
  tabs: ReactNode;
  children?: ReactNode;
  onClose: () => void;
}

/** Lo mismo, sin salir de la canción. */
export const ShareSheet = ({ leader, tabs, children, onClose }: ShareSheetProps) => (
  <Sheet title="Banda conectada" onClose={onClose} letKeys>
    {() => (
      <>
        {tabs}
        <SharePanel leader={leader} />
        {children}
      </>
    )}
  </Sheet>
);
