import { recall, remember } from "../ui/memory";

/** Adónde se entra, y con qué código. */
export interface Address {
  host: string;
  code: string;
}

/** Donde atiende la app de Android. El programa de la compu usa otro, y por eso lo muestran los dos. */
const USUAL_PORT = 7070;
const LAST = "respaldo: a quién sigue";

/** Lo que escribieron o pegaron: solo la dirección, o el link entero. `null` si no se entiende. */
export function readHost(text: string): string | null {
  const [, name = "", port = USUAL_PORT] =
    /^(?:http:\/\/)?(\d{1,3}(?:\.\d{1,3}){3}|localhost)(?::(\d{1,5}))?(?:\/.*)?$/i.exec(
      text.trim(),
    ) ?? [];
  const fits = name.split(".").every((part) => !(Number(part) > 255));
  return name && fits && Number(port) <= 65_535 ? `${name.toLowerCase()}:${port}` : null;
}

export const readCode = (text: string) => /#(\d{4})$/.exec(text.trim())?.[1] ?? null;

export function lastAddress(): Address {
  const saved = recall(LAST) as Partial<Address> | null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return { host: text(saved?.host), code: text(saved?.code) };
}
export const keepAddress = (address: Address) => remember(LAST, { ...address });
