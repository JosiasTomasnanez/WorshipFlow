import type { LucideIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "../ui/button";
import { type Address, lastAddress, readCode, readHost } from "./address";

const FIELD =
  "mt-2 block h-13 w-full rounded-xl bg-deep px-4 font-mono text-lg font-medium text-ink inset-ring inset-ring-line select-text placeholder:text-soft/50";

interface AddressFormProps {
  /** Lo que dice el botón. */
  children: string;
  icon?: LucideIcon;
  /** Ahora no se puede. */
  busy?: boolean;
  /** Qué pasó la última vez, si no se pudo entrar. */
  problem?: string;
  onEnter: (address: Address) => void;
}

/** La dirección y el código que muestra otro equipo, para entrar en él. Se acuerda de los últimos. */
export function AddressForm({ children, icon, busy, problem, onEnter }: AddressFormProps) {
  const [last] = useState(lastAddress);
  const [address, setAddress] = useState(last.host);
  const [code, setCode] = useState(last.code);
  const host = readHost(address);
  const ready = host !== null && /^\d{4}$/.test(code) && !busy;
  const enter = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onEnter({ host, code });
  };
  return (
    <form onSubmit={enter} className="mt-4 grid gap-4">
      {problem && (
        <p role="alert" data-tone="careful" className="text-bright text-pretty">
          {problem}
        </p>
      )}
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
          className={FIELD}
        />
      </label>
      <label className="block text-[0.9375rem] text-soft">
        Su código
        <input
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="go"
          placeholder="0000"
          maxLength={4}
          value={code}
          onChange={({ target }) => setCode(target.value.replace(/\D/g, ""))}
          className={`${FIELD} tracking-[0.2em]`}
        />
      </label>
      <Button
        type="submit"
        {...(icon && { icon })}
        disabled={!ready}
        className="min-h-12! text-base!"
      >
        {children}
      </Button>
    </form>
  );
}
