import { decodeQR } from "qr/decode.js";
import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import { readCode, readHost } from "./address";
import { read } from "./camera";

const ADDRESS = "http://192.168.100.112:7070/#4821";
const [WIDTH, HEIGHT] = [540, 720];

interface Look {
  /** Cuánto mide cada cuadradito, en puntos. */
  dot: number;
  /** Girado, en grados. */
  turn?: number;
  /** De costado: un lado queda más chico que el otro. */
  tilt?: number;
  /** Luz despareja, y el ruido de una cámara de noche. */
  shade?: number;
  noise?: number;
  /** Cuántos puntos se mezclan, fuera de foco. */
  blur?: number;
}

/** El mismo dibujo que hace `qr.tsx`, como lo ve una cámara. */
function photo({ dot, turn = 0, tilt = 0, shade = 0, noise = 0, blur = 0 }: Look): ImageData {
  const { size, data: dots } = encode(ADDRESS, { ecc: "M", border: 3 });
  const angle = (turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  let seed = 7;
  const chance = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647 - 0.5;
  };
  const light = (x: number, y: number) => {
    const [dx, dy] = [x - WIDTH / 2, y - HEIGHT / 2];
    const far = 1 + (tilt * dy) / HEIGHT;
    const across = ((dx * cos + dy * sin) * far) / dot + size / 2;
    const down = ((dy * cos - dx * sin) * far) / dot + size / 2;
    const dark = dots[Math.floor(down)]?.[Math.floor(across)];
    return dark === undefined ? 90 : dark ? 25 : 215;
  };
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      let sum = 0;
      for (let near = -blur; near <= blur; near++) sum += light(x + near, y) + light(x, y + near);
      const seen = (sum / (4 * blur + 2)) * (1 - (shade * x) / WIDTH) + chance() * noise;
      data.set([seen, seen, seen, 255], 4 * (y * WIDTH + x));
    }
  }
  return { data, width: WIDTH, height: HEIGHT } as ImageData;
}

describe("leer el código con la cámara", () => {
  it.each<[string, Look]>([
    ["de frente", { dot: 10 }],
    ["de lejos", { dot: 3.4 }],
    ["torcido", { dot: 9, turn: 17 }],
    ["patas para arriba", { dot: 9, turn: 188 }],
    ["de costado", { dot: 9, turn: 5, tilt: 0.35 }],
    ["con sombra y ruido", { dot: 8, turn: -8, shade: 0.5, noise: 40 }],
    ["fuera de foco", { dot: 9, turn: 4, blur: 3, noise: 15 }],
  ])("%s", (_, look) => {
    const text = read(decodeQR, photo(look));
    expect(text).toBe(ADDRESS);
    expect([readHost(text ?? ""), readCode(text ?? "")]).toEqual(["192.168.100.112:7070", "4821"]);
  });

  it("si no hay ninguno, sigue mirando", () => {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(120);
    expect(read(decodeQR, { data, width: WIDTH, height: HEIGHT } as ImageData)).toBeNull();
  });
});
