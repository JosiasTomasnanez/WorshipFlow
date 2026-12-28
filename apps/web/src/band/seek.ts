/** Encontrar en el wifi al equipo que dirige: quien entra escribe el código, y nada más. */
import { useEffect } from "react";
import { type Server, server } from "./leader";

/** `nobody`: en este wifi no dirige nadie. `code`: sí, pero ninguno tiene ese código. */
export type Sought = { host: string } | { problem: "nobody" | "code" };

/** Lo más que se espera la respuesta del equipo. Suele tardar menos de tres segundos. */
const PATIENCE = 5000;
/** Lo que se espera a que atienda uno, y desde ahí a que diga que el código no era. */
const REACH = 3000;
const DOUBT = 1500;

type Socket = Pick<WebSocket, "close" | "onopen" | "onclose">;

export const dial = (host: string, code: string) => new WebSocket(`ws://${host}/?${code}`);

/** Quién dirige en este wifi. */
function around(server: Pick<Server, "find">): Promise<string[]> {
  return new Promise((done) => {
    const finish = (hosts: string[]) => {
      clearTimeout(timer);
      removeEventListener("message", hear);
      done(hosts);
    };
    const hear = ({ data }: MessageEvent) => {
      const [, hosts] = /^found (.*)$/.exec(String(data)) ?? [];
      if (hosts !== undefined) finish(hosts.split(" ").filter(Boolean));
    };
    const timer = setTimeout(() => finish([]), PATIENCE);
    addEventListener("message", hear);
    server.find();
  });
}

/** Si a ese equipo se entra con ese código. Al que se equivoca lo corta un segundo después; al otro, no. */
function knock(host: string, code: string, connect: NonNullable<SeekOptions["connect"]>) {
  return new Promise<boolean>((done) => {
    const socket: Socket = connect(host, code);
    const finish = (right: boolean) => {
      clearTimeout(timer);
      socket.onclose = null;
      socket.close();
      done(right);
    };
    let timer = setTimeout(() => finish(false), REACH);
    socket.onopen = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(true), DOUBT);
    };
    socket.onclose = () => finish(false);
  });
}

interface SeekOptions {
  /** Confirmar que tenga ese código, aunque haya uno solo. Si no, si no era, lo dice recién al entrar. */
  sure?: boolean;
  from?: Pick<Server, "find" | "near"> | null;
  connect?: (host: string, code: string) => Socket;
}

/** El equipo que tiene ese código. */
export async function seek(code: string, options: SeekOptions = {}): Promise<Sought> {
  const { sure = false, from = server, connect = dial } = options;
  if (!from) return { problem: "nobody" };
  const release = hold(from);
  try {
    return await search(code, sure, from, connect);
  } finally {
    release();
  }
}

async function search(
  code: string,
  sure: boolean,
  from: Pick<Server, "find">,
  connect: NonNullable<SeekOptions["connect"]>,
): Promise<Sought> {
  const hosts = await around(from);
  const [only, ...others] = hosts;
  if (!only) return { problem: "nobody" };
  if (others.length === 0 && !sure) return { host: only };
  const right = await Promise.all(hosts.map((host) => knock(host, code, connect)));
  const host = hosts[right.indexOf(true)];
  return host ? { host } : { problem: "code" };
}

/** Cuántos lo necesitan ahora. */
let uses = 0;
function hold(server: Pick<Server, "near">) {
  if (uses++ === 0) server.near(true);
  return () => {
    if (--uses === 0) server.near(false);
  };
}

/** Mientras se sigue a otro equipo, o se le piden canciones, todo va por el wifi. */
export function useNear(active = true) {
  useEffect(() => (active && server ? hold(server) : undefined), [active]);
}
