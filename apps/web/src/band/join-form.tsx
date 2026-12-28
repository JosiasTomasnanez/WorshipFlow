import { type LucideIcon, ScanLine } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../ui/button";
import { type Address, lastAddress, readCode, readHost } from "./address";
import { hasCamera } from "./camera";
import { server } from "./leader";
import { ScanSheet } from "./scan-sheet";
import { type Sought, seek } from "./seek";

const FIELD =
  "mt-2 block w-full rounded-xl bg-deep px-4 font-mono text-ink inset-ring inset-ring-line select-text";

const UNFOUND = {
  nobody:
    "No encuentro ninguno compartiendo en este wifi. Fijate que los dos equipos estén en el mismo, y que el otro esté compartiendo. Si está y no aparece, escribí también su dirección.",
  code: "En este wifi comparten varios equipos, y ninguno tiene ese código. Fijate cuál muestra ahora el que buscás.",
} as const;

interface JoinFormProps {
  /** Lo que dice el botón. */
  children: string;
  icon?: LucideIcon;
  /** Ahora no se puede. */
  busy?: boolean;
  /** Qué pasó la última vez, si no se pudo entrar. */
  problem?: string;
  /** Lo que haya que preguntar además. */
  extra?: ReactNode;
  onEnter: (address: Address) => void;
}

/**
 * Para entrar en otro equipo: se escribe el código que muestra, o se lo escanea. A cuál, lo encuentra la app. Un navegador
 * no puede buscarlo: ahí hace falta también la dirección.
 */
export function JoinForm(props: JoinFormProps) {
  const { children, icon, busy = false, extra, onEnter } = props;
  const [last] = useState(lastAddress);
  const [code, setCode] = useState(last.code);
  const [address, setAddress] = useState(server ? "" : last.host);
  const [typing, type] = useState(server === null);
  const [searching, setSearching] = useState(false);
  const [unfound, setUnfound] = useState<Extract<Sought, { problem: string }>["problem"]>();
  const [scanning, setScanning] = useState(false);
  const [camera, setCamera] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    hasCamera().then((has) => here.current && setCamera(has));
    return () => {
      here.current = false;
    };
  }, []);

  const host = readHost(address);
  const byAddress = typing && address.trim() !== "";
  const ready = /^\d{4}$/.test(code) && (byAddress ? host !== null : server !== null);
  const problem = unfound ? UNFOUND[unfound] : props.problem;
  const enter = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy || searching) return;
    setUnfound(undefined);
    if (byAddress && host) return onEnter({ host, code });
    setSearching(true);
    const found = await seek(code);
    if (!here.current) return;
    setSearching(false);
    if ("host" in found) return onEnter({ host: found.host, code });
    setUnfound(found.problem);
    if (found.problem === "nobody") type(true);
  };
  return (
    <form onSubmit={enter} className="grid gap-4">
      {problem && !searching && (
        <p role="alert" data-tone="careful" className="text-bright text-pretty">
          {problem}
        </p>
      )}
      {typing && (
        <label className="block text-[0.9375rem] text-soft">
          La dirección que muestra el otro equipo
          <input
            inputMode="url"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            placeholder="192.168.0.12:7070"
            maxLength={60}
            value={address}
            onChange={({ target }) => {
              setAddress(target.value);
              setCode((now) => readCode(target.value) ?? now);
            }}
            className={`${FIELD} h-13 text-lg font-medium placeholder:text-soft/50`}
          />
        </label>
      )}
      <label className="block text-[0.9375rem] text-soft">
        El código que muestra el otro equipo
        <input
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="go"
          placeholder="0000"
          maxLength={4}
          value={code}
          onChange={({ target }) => setCode(target.value.replace(/\D/g, ""))}
          className={`${FIELD} h-16 text-3xl font-semibold tracking-[0.3em] placeholder:text-soft/40`}
        />
      </label>
      {extra}
      <Button type="submit" main {...(icon && { icon })} disabled={!ready || busy || searching}>
        {searching ? "Buscándolo en el wifi…" : children}
      </Button>
      {camera && (
        <Button
          icon={ScanLine}
          disabled={busy || searching}
          onClick={() => setScanning(true)}
          className="min-h-12! text-base!"
        >
          Escanear el código
        </Button>
      )}
      {!typing && (
        <button
          type="button"
          onClick={() => type(true)}
          className="-my-2 min-h-11 text-[0.9375rem] text-soft underline decoration-line underline-offset-4"
        >
          Escribir su dirección
        </button>
      )}
      {scanning && (
        <ScanSheet
          onClose={() => setScanning(false)}
          onRead={(read) => {
            setScanning(false);
            setUnfound(undefined);
            onEnter(read);
          }}
        />
      )}
    </form>
  );
}
