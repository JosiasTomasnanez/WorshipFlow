import { useState, useSyncExternalStore } from "react";
import { TextBox } from "../setlist/text-box";
import { PANEL, Page, Title } from "../ui/page";
import { type Address, keepAddress } from "./address";
import { FOLLOW } from "./follow-screen";
import { JoinForm } from "./join-form";
import { type Leader, leader } from "./leader";
import { keepName, myName } from "./me";
import { SharePanel } from "./share-panel";
import { LONGEST_NAME } from "./wire";

/** Que la banda vea esta pantalla en sus equipos, o que este siga a otro. */
export const BandScreen = () => (
  <Page tone="ready">
    <Title>Banda conectada</Title>
    {leader ? <Both leader={leader} /> : <Elsewhere />}
  </Page>
);

function Both({ leader }: { leader: Leader }) {
  useSyncExternalStore(leader.subscribe, leader.version);
  const [name, setName] = useState(myName);
  const enter = (address: Address) => {
    keepName(name.trim());
    keepAddress(address);
    location.hash = FOLLOW;
  };
  return (
    <>
      <SharePanel leader={leader} />
      {leader.on ? (
        <p className="text-soft text-pretty">
          Para entrar a la de otro equipo, primero dejá de compartir desde este.
        </p>
      ) : (
        <section aria-label="Entrar con el código" className={`${PANEL} max-w-md`}>
          <h2 className="text-xl leading-tight font-bold tracking-tight">Entrar con el código</h2>
          <p className="mt-2 mb-4 text-soft text-pretty">
            Ves la letra, los acordes y la parte que viene, al mismo tiempo que el que dirige. Los
            dos tienen que estar en el mismo wifi.
          </p>
          <JoinForm
            extra={
              <TextBox
                label="Tu nombre, para que sepan quién está"
                value={name}
                placeholder="Opcional"
                longest={LONGEST_NAME}
                onChange={setName}
              />
            }
            onEnter={enter}
          >
            Entrar
          </JoinForm>
        </section>
      )}
    </>
  );
}

/** Desde una página segura, un navegador no deja hablarle a otro equipo del wifi: hay que abrir la página que da él. */
const Elsewhere = () => (
  <>
    <p className="max-w-prose text-lg text-soft text-pretty">
      Para mirar alcanza con cualquier navegador: escaneá el código que muestra el equipo que
      dirige, o escribí su dirección. Se comparte desde la app de Android, o desde el programa para
      la compu.
    </p>
    <section aria-label="Entrar con el código" className={`${PANEL} max-w-md`}>
      <JoinForm
        onEnter={(address) => {
          keepAddress(address);
          location.assign(`http://${address.host}/#${address.code}`);
        }}
      >
        Entrar
      </JoinForm>
    </section>
  </>
);
