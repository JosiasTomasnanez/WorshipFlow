// Dibuja los íconos de la app a partir de `icon.svg`. Hay que correrlo solo si cambia el dibujo.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const folder = new URL("../apps/web/public/", import.meta.url);
const desk = new URL("../crates/wf-desk/", import.meta.url);
const svg = readFileSync(new URL("icon.svg", folder), "utf8");
const browser = await chromium.launch();

/** En una compu el sistema no le redondea las puntas, y una Mac espera un borde libre alrededor. */
async function draw(size, { round = 0, margin = 0 } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = size * (1 - 2 * margin);
  const style = `body{margin:${size * margin}px}svg{display:block;width:${inner}px;height:${inner}px;border-radius:${100 * round}%}`;
  await page.setContent(`<style>${style}</style>${svg}`);
  const picture = await page.screenshot({ omitBackground: round > 0 });
  await page.close();
  return picture;
}

for (const [name, size] of [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
]) {
  writeFileSync(new URL(name, folder), await draw(size));
}

// Windows: una lista de dibujos, y atrás los dibujos.
const sizes = [16, 24, 32, 48, 64, 256];
const pictures = [];
for (const size of sizes) pictures.push(await draw(size, { round: 0.18 }));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let place = head.length;
for (const [at, picture] of pictures.entries()) {
  const row = 6 + 16 * at;
  // Un 0 quiere decir 256.
  head.writeUInt8(sizes[at] % 256, row);
  head.writeUInt8(sizes[at] % 256, row + 1);
  head.writeUInt16LE(1, row + 4);
  head.writeUInt16LE(32, row + 6);
  head.writeUInt32LE(picture.length, row + 8);
  head.writeUInt32LE(place, row + 12);
  place += picture.length;
}
writeFileSync(new URL("icon.ico", desk), Buffer.concat([head, ...pictures]));

// Mac: cada dibujo con su nombre y su largo.
const chunk = (name, content) => {
  const start = Buffer.alloc(8);
  start.write(name, "latin1");
  start.writeUInt32BE(content.length + 8, 4);
  return Buffer.concat([start, content]);
};
const drawn = [];
for (const [name, size] of [
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
]) {
  drawn.push(chunk(name, await draw(size, { round: 0.22, margin: 0.1 })));
}
writeFileSync(new URL("icon.icns", desk), chunk("icns", Buffer.concat(drawn)));
await browser.close();
