import { deviceName } from "../ui/device";
import { recall, remember } from "../ui/memory";
import { LONGEST_NAME } from "./wire";

const TOKEN = "banda: quién soy";
const NAME = "banda: mi nombre";

/** El mismo cada vez que se entra desde este equipo: así se acuerda si podía manejar. */
export function myToken(): string {
  const saved = recall(TOKEN);
  if (typeof saved === "string" && saved) return saved;
  const token = crypto.getRandomValues(new Uint32Array(4)).join("-");
  remember(TOKEN, token);
  return token;
}

export function myName(): string {
  const saved = recall(NAME);
  return typeof saved === "string" ? saved.slice(0, LONGEST_NAME) : "";
}
export const keepName = (name: string) => remember(NAME, name);

/** «iPhone», «Android» o «Windows»: con qué navegador entró, al que dirige no le dice nada. */
export const myDevice = () =>
  deviceName(navigator.userAgent, navigator.maxTouchPoints).split(/[ ,]/)[0] ?? "";
