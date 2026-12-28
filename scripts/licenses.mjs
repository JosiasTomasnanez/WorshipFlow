// Junta las licencias de lo que queda adentro de lo que se compila con Rust. Lo usa build-wasm.sh, así la lista
// es siempre la de lo que se compiló.
// licenses.mjs <salida> <para qué equipo, o «todos»> <paquetes…>
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [out, target, ...roots] = process.argv.slice(2);

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const run = (command, ...args) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const only = target === "todos" ? [] : ["--filter-platform", target];
const { packages, resolve } = JSON.parse(
  run("cargo", "metadata", "--format-version", "1", ...only),
);
const known = new Map(packages.map((one) => [one.id, one]));
const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));

/** Lo que solo trabaja al compilar no queda adentro. */
const builder = ({ targets }) => targets.some(({ kind }) => kind.includes("proc-macro"));

const used = new Set();
const pending = packages.filter(({ name }) => roots.includes(name)).map(({ id }) => id);
while (pending.length > 0) {
  const id = pending.pop();
  if (used.has(id) || builder(known.get(id))) continue;
  used.add(id);
  for (const { pkg, dep_kinds } of nodes.get(id).deps) {
    if (dep_kinds.some(({ kind }) => kind === null)) pending.push(pkg);
  }
}

const licensesIn = (folder, recursive) =>
  readdirSync(folder, { withFileTypes: true, recursive })
    .filter((entry) => entry.isFile() && /^(licen[sc]e|copying|notice)/i.test(entry.name))
    .map(({ name, parentPath }) => path.join(parentPath, name));

/**
 * Entre varias a elección se toma MIT, que es la más corta. Los avisos van siempre, y también las licencias de
 * lo que trae copiado adentro, que puede ser de otras personas.
 */
function textOf({ name, license, authors, manifest_path }) {
  const folder = path.dirname(manifest_path);
  const files = licensesIn(folder, false);
  const mit = files.filter((file) => /mit/i.test(path.basename(file)));
  const chosen = license.includes("MIT") && mit.length > 0 ? mit : files;
  const inside = licensesIn(folder, true).filter((file) => !files.includes(file));
  if (chosen.length > 0) {
    const texts = [...chosen, ...inside].map((file) => readFileSync(file, "utf8").trim());
    return [...new Set(texts)].join("\n\n");
  }
  if (!license.includes("MIT")) throw new Error(`${name} no trae su licencia (${license})`);
  return `Copyright (c) ${authors.join(", ") || `The ${name} developers`}\n\n${MIT}`;
}

const list = [...used]
  .map((id) => known.get(id))
  .filter(({ source }) => source)
  .map((one) => ({
    name: one.name,
    version: one.version,
    license: one.license,
    source: `https://crates.io/crates/${one.name}/${one.version}`,
    text: textOf(one),
  }));
list.push({
  name: "rust-std",
  version: run("rustc", "--version").split(" ")[1],
  license: "MIT OR Apache-2.0",
  source: "https://github.com/rust-lang/rust",
  text: `Copyright (c) The Rust Project Contributors\n\n${MIT}`,
});
list.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(out, JSON.stringify(list));
console.log(`${list.length} licencias de ${roots.join(" y ")}`);
