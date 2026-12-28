/** Lo que tiene que cumplir el servidor de la banda, con conexiones de verdad: el de Android y el de la compu. */
import { createHash, randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/** `start` lo levanta con una carpeta, y cuenta lo que pasa. */
export function suite(start) {
  let desk;
  /** Todo lo que fue pasando, un renglón por cosa. */
  let events = [];
  let count = 0;

  beforeAll(async () => {
    const folder = path.join(mkdtempSync(path.join(tmpdir(), "banda-")), "pagina");
    mkdirSync(path.join(folder, "assets"), { recursive: true });
    writeFileSync(path.join(folder, "banda.html"), "<title>Ñandú</title>");
    writeFileSync(path.join(folder, "index.html"), "la app entera");
    writeFileSync(path.join(folder, "assets/uno-Ab_1.js"), "x".repeat(300_000));
    writeFileSync(path.join(folder, "../secreto.txt"), "no");
    desk = await start(folder, (line) => events.push(line));
  }, 180_000);
  afterAll(() => desk?.stop());
  beforeEach(() => {
    events = [];
  });

  // Por la hora, y no por las vueltas: en Windows cada espera dura más de lo que se pide.
  async function until(ready, what) {
    for (const end = performance.now() + 4000; performance.now() < end; ) {
      const found = ready();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error(`Se esperaba ${what}. Pasó: ${JSON.stringify(events).slice(0, 500)}`);
  }

  /** Pide una dirección tal cual, sin que nadie la arregle antes. */
  const ask = (address, { method = "GET", ...headers } = {}) =>
    new Promise((resolve, reject) => {
      const options = { port: desk.port, path: address, method, headers, agent: false };
      const asked = request(options, (answer) => {
        const parts = [];
        answer.on("data", (part) => parts.push(part));
        answer.on("end", () => {
          const { statusCode: status, headers } = answer;
          resolve({ status, headers, body: Buffer.concat(parts).toString() });
        });
      });
      asked.on("error", reject);
      asked.end();
    });

  const TEXT = 1;
  const CLOSE = 8;
  const PING = 9;
  const PONG = 10;

  /** Lo que manda un navegador: siempre tapado. */
  function frame(kind, body, { last = true, masked = true } = {}) {
    const content = Buffer.from(body);
    const long = content.length > 125;
    const head = Buffer.alloc(long ? 4 : 2);
    head[0] = (last ? 0x80 : 0) | kind;
    head[1] = (masked ? 0x80 : 0) | (long ? 126 : content.length);
    if (long) head.writeUInt16BE(content.length, 2);
    if (!masked) return Buffer.concat([head, content]);
    const mask = randomBytes(4);
    return Buffer.concat([head, mask, content.map((byte, at) => byte ^ mask[at % 4])]);
  }

  /** Saca del principio un mensaje entero, si ya llegó todo. */
  function unframe(bytes) {
    if (bytes.length < 2) return null;
    const short = bytes[1] & 0x7f;
    const start = short < 126 ? 2 : short === 126 ? 4 : 10;
    if (bytes.length < start) return null;
    const size =
      short < 126
        ? short
        : short === 126
          ? bytes.readUInt16BE(2)
          : Number(bytes.readBigUInt64BE(2));
    if (bytes.length < start + size) return null;
    const body = bytes.subarray(start, start + size);
    return { kind: bytes[0] & 0x0f, body, rest: bytes.subarray(start + size) };
  }

  /** Uno que entra a mirar. Con `deaf`, no lee nada de lo que le mandan. */
  async function join({ origin, deaf = false } = {}) {
    const code = `codigo-${++count}`;
    const host = `127.0.0.1:${desk.port}`;
    const key = randomBytes(16).toString("base64");
    const socket = connect(desk.port, "127.0.0.1");
    const guest = { code, socket, heard: [], pongs: 0, closed: null, answer: null };
    let bytes = Buffer.alloc(0);
    const take = (part) => {
      bytes = Buffer.concat([bytes, part]);
      const end = guest.answer === null ? bytes.indexOf("\r\n\r\n") : -1;
      if (end >= 0) {
        guest.answer = bytes.subarray(0, end).toString();
        bytes = bytes.subarray(end + 4);
      }
      if (guest.answer === null) return;
      for (let next = unframe(bytes); next; next = unframe(bytes)) {
        bytes = next.rest;
        if (next.kind === TEXT) guest.heard.push(next.body.toString());
        if (next.kind === PONG) guest.pongs++;
        if (next.kind === CLOSE) guest.closed = next.body.length ? next.body.readUInt16BE(0) : 1005;
      }
    };
    if (!deaf) socket.on("data", take);
    socket.on("error", () => {});
    socket.on("close", () => {
      guest.closed ??= 1006;
    });
    const lines = [
      `GET /banda?${code} HTTP/1.1`,
      ...[
        `Host: ${host}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Version: 13",
      ],
      ...[`Sec-WebSocket-Key: ${key}`, `Origin: ${origin ?? `http://${host}`}`],
    ];
    socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (origin) return guest;
    const joined = () =>
      events
        .map((line) => line.split(" "))
        .find(([what, , sent]) => what === "joined" && sent === code);
    const [, who] = await until(joined, "que entre");
    if (!deaf) {
      await until(() => guest.answer, "el saludo");
      const magic = `${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
      const accept = createHash("sha1").update(magic).digest("base64");
      expect(guest.answer).toContain(`Sec-WebSocket-Accept: ${accept}`);
    }
    const say = (text, how) => socket.write(frame(TEXT, text, how));
    return Object.assign(guest, { who: Number(who), say });
  }

  describe("la página", () => {
    it("es la de la banda, con sus acentos y sin guardarse", async () => {
      const { status, headers, body } = await ask("/");
      expect([status, body]).toEqual([200, "<title>Ñandú</title>"]);
      expect(headers).toMatchObject({
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
      });
    });

    it("lo que lleva la versión en el nombre se guarda para siempre", async () => {
      const { status, headers, body } = await ask("/assets/uno-Ab_1.js");
      expect([status, body.length]).toEqual([200, 300_000]);
      expect(headers["content-type"]).toBe("text/javascript; charset=utf-8");
      expect(headers["cache-control"]).toContain("immutable");
    });

    it.each([
      ...["/no-esta.html", "/index.html", "/../secreto.txt", "/assets/../../secreto.txt"],
      ...["/assets/", "//etc/passwd", "/%2e%2e/secreto.txt", "/assets%2f..%2fbanda.html"],
    ])("no muestra %s", async (address) => {
      expect((await ask(address)).status).toBe(404);
    });

    it("con un nombre en lugar de los números no contesta: podría ser una página de internet", async () => {
      expect((await ask("/", { host: "ejemplo.com" })).status).toBe(403);
      expect((await ask("/", { host: `192.168.0.12:${desk.port}` })).status).toBe(200);
      expect((await ask("/", { host: `localhost:${desk.port}` })).status).toBe(200);
    });

    it("solo se puede leer", async () => {
      expect((await ask("/", { method: "POST" })).status).toBe(403);
    });
  });

  describe("los mensajes", () => {
    it("van y vienen enteros, con acentos y de cualquier largo", async () => {
      const guest = await join();
      for (const size of [1, 125, 126, 5000]) guest.say("ñ".repeat(size));
      const said = () => events.filter((line) => line.startsWith(`said ${guest.who} `));
      await until(() => said().length === 4, "que lleguen los cuatro");
      expect(said().map((line) => line.split(" ")[2].length)).toEqual([1, 125, 126, 5000]);

      for (const size of [1, 62, 63, 40_000, 70_000]) desk.send(guest.who, "ñ".repeat(size));
      await until(() => guest.heard.length === 5, "que los reciba");
      expect(guest.heard.map((text) => text.length)).toEqual([1, 62, 63, 40_000, 70_000]);
      expect(new Set(guest.heard.join(""))).toEqual(new Set("ñ"));
      guest.socket.destroy();
    });

    it("a cada uno, lo suyo", async () => {
      const [one, other] = [await join(), await join()];
      desk.send(one.who, "para uno");
      desk.send(other.who, "para otro");
      desk.send(9999, "para nadie");
      await until(() => one.heard.length + other.heard.length === 2, "que lleguen");
      expect([one.heard, other.heard]).toEqual([["para uno"], ["para otro"]]);
      one.socket.destroy();
      await until(() => events.includes(`left ${one.who} `), "que se note que se fue");
      expect(events).not.toContain(`left ${other.who} `);
      other.socket.destroy();
    });

    it("la hora la contesta solo, y enseguida", async () => {
      const guest = await join();
      const times = [];
      for (let turn = 0; turn < 20; turn++) {
        const sent = performance.now();
        guest.say(`t ${sent}`);
        await new Promise((resolve) => {
          const wait = () => (guest.heard.length > turn ? resolve() : setImmediate(wait));
          wait();
        });
        const [name, back, there] = guest.heard[turn].split(" ");
        expect([name, Number(back)]).toEqual(["t", sent]);
        times.push({ took: performance.now() - sent, there: Number(there) });
      }
      // Lo que se anotó al arrancar sirve para saber qué hora tiene.
      const now = performance.timeOrigin + performance.now() + desk.ahead;
      expect(Math.abs(times.at(-1).there - now)).toBeLessThan(30);
      expect(Math.min(...times.map(({ took }) => took))).toBeLessThan(10);
      expect(events.filter((line) => line.startsWith("said"))).toEqual([]);
      guest.socket.destroy();
    });

    it("uno que llega en pedazos se junta, y un aviso en el medio no lo rompe", async () => {
      const guest = await join();
      guest.say("Entra ", { last: false });
      guest.socket.write(frame(PING, "¿estás?"));
      guest.socket.write(frame(0, "en ", { last: false }));
      guest.socket.write(frame(0, "cuatro"));
      await until(() => events.includes(`said ${guest.who} Entra en cuatro`), "el mensaje entero");
      await until(() => guest.pongs === 1, "la respuesta al aviso");
      guest.socket.destroy();
    });

    it("al sacarlo le llega por qué", async () => {
      const guest = await join();
      desk.send(guest.who, "chau");
      desk.drop(guest.who, 4001);
      await until(() => guest.closed, "que se corte");
      expect([guest.heard, guest.closed]).toEqual([["chau"], 4001]);
      await until(() => events.includes(`left ${guest.who} `), "que se note que se fue");
    });
  });

  describe("lo que no tiene que pasar", () => {
    it("otra página abierta en ese equipo no puede entrar por él", async () => {
      const guest = await join({ origin: "http://ejemplo.com" });
      await until(() => guest.closed, "que se corte");
      expect(guest.answer).toMatch(/^HTTP\/1\.1 403/);
      expect(events).toEqual([]);
    });

    it("la misma app, desde otro equipo, sí: es para quedar de respaldo", async () => {
      for (const origin of ["https://appassets.androidplatform.net", "http://localhost:7077"]) {
        const guest = await join({ origin });
        await until(() => guest.answer, "que conteste");
        expect(guest.answer).toMatch(/^HTTP\/1\.1 101/);
      }
    });

    it("uno que no lee no demora a los demás, y al final se lo saca", async () => {
      const [deaf, other] = [await join({ deaf: true }), await join()];
      const long = "x".repeat(400_000);
      for (let turn = 0; turn < 120; turn++) desk.send(deaf.who, long);
      desk.send(other.who, "hola");
      await until(() => other.heard.length === 1, "que le llegue al que sí lee");
      await until(() => events.includes(`left ${deaf.who} `), "que saque al que no lee");
      deaf.socket.destroy();
      other.socket.destroy();
    });

    it("lo que no es de un navegador se corta, y todo sigue andando", async () => {
      const odd = [
        ...["\r\n\r\n", "GET\r\n\r\n", "\0".repeat(500), `GET / HTTP/1.1\r\n${"x".repeat(20_000)}`],
        "GET / HTTP/1.1\r\nHost\r\n: \r\n\r\n",
      ];
      for (const text of odd) {
        const socket = connect(desk.port, "127.0.0.1");
        socket.on("error", () => {});
        socket.write(text);
        socket.end();
        await new Promise((resolve) => socket.on("close", resolve).resume());
      }
      const huge = Buffer.from([
        0x81, 0xff, 0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 2, 3, 4,
      ]);
      const long = frame(TEXT, "x".repeat(20_000));
      for (const bytes of [frame(TEXT, "hola", { masked: false }), huge, long, randomBytes(2)]) {
        const guest = await join();
        guest.socket.write(bytes);
        guest.socket.end();
        await until(() => events.includes(`left ${guest.who} `), "que se corte");
        expect(events.filter((line) => line.startsWith(`said ${guest.who}`))).toEqual([]);
      }
      expect((await ask("/")).status).toBe(200);
    });

    it("los que se van no dejan nada andando", async () => {
      const threads = async () => {
        events = [];
        desk.threads();
        const line = await until(
          () => events.find((one) => one.startsWith("threads")),
          "la cuenta",
        );
        return Number(line.split(" ")[1]);
      };
      const settled = async (most) => {
        const end = performance.now() + 3000;
        let now = await threads();
        while (now > most && performance.now() < end) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          now = await threads();
        }
        return now;
      };
      const before = await settled(6);
      for (let turn = 0; turn < 5; turn++) {
        const guests = await Promise.all(Array.from({ length: 20 }, () => join()));
        for (const { socket } of guests) socket.destroy();
        await ask("/");
      }
      expect(await settled(before)).toBeLessThanOrEqual(before);
      // En Windows, contarlos tarda.
    }, 30_000);

    it("si entran más de los que puede atender, los que están siguen", async () => {
      const guests = await Promise.all(Array.from({ length: 58 }, () => join()));
      const more = Array.from({ length: 20 }, () => {
        const socket = connect(desk.port, "127.0.0.1");
        socket.on("error", () => {});
        return socket.resume();
      });
      await until(
        () => more.filter(({ destroyed }) => destroyed).length >= 18,
        "que corte a los de más",
      );
      for (const { who } of guests) desk.send(who, "sigan");
      await until(() => guests.every(({ heard }) => heard.length === 1), "que les llegue a todos");
      for (const { socket } of guests) socket.destroy();
      for (const socket of more) socket.destroy();
    });
  });

  /** Le manda eso como lo mandan los que buscan quién dirige, y junta lo que contesta en ese rato. */
  async function shout(texts, patience = 300) {
    const socket = createSocket("udp4");
    const heard = [];
    socket.on("message", (text) => heard.push(text.toString()));
    // En Windows avisa así que allá no hay nadie.
    socket.on("error", () => {});
    for (const text of texts) socket.send(text, desk.port, "127.0.0.1");
    await new Promise((resolve) => setTimeout(resolve, patience));
    socket.close();
    return heard;
  }

  describe("los que lo buscan en el wifi", () => {
    it("le preguntan, y contesta por dónde se entra", async () => {
      expect(await shout(["worshipflow?"])).toEqual([`worshipflow ${desk.port}`]);
    });

    it("a cualquier otra cosa no contesta, y sigue atendiendo", async () => {
      const odd = ["", "hola", "worshipflow", "worshipflow?!", "WORSHIPFLOW?", "x".repeat(1200)];
      expect(await shout(odd)).toEqual([]);
      expect(await shout(["worshipflow?", "worshipflow?"])).toHaveLength(2);
    });
  });

  describe("al dejar de compartir", () => {
    it("se cortan todos, y nadie más puede entrar ni lo encuentra", async () => {
      const guest = await join();
      desk.close();
      await until(() => guest.closed, "que se corte");
      await expect(ask("/")).rejects.toThrow();
      expect(await shout(["worshipflow?"])).toEqual([]);
    });
  });
}
