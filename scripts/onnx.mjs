// Lee un modelo guardado en ONNX: solo las tablas de números y el nombre de cada cuenta que las usa.

/** Los campos de un mensaje de Protocol Buffers, de a uno: su número y lo que trae. */
function* fields(bytes) {
  let at = 0;
  const number = () => {
    let sum = 0;
    for (let times = 1; ; times *= 128) {
      const byte = bytes[at++];
      sum += (byte & 127) * times;
      if (byte < 128) return sum;
    }
  };
  while (at < bytes.length) {
    const key = number();
    const [field, kind] = [Math.floor(key / 8), key % 8];
    if (kind === 0) yield [field, number()];
    else {
      const size = kind === 2 ? number() : kind === 1 ? 8 : 4;
      yield [field, bytes.subarray(at, at + size)];
      at += size;
    }
  }
}

const text = (bytes) => bytes.toString("utf8");

function table(bytes) {
  const one = { dims: [], name: "", kind: 0, data: null };
  for (const [field, value] of fields(bytes)) {
    if (field === 1) one.dims.push(value);
    if (field === 2) one.kind = value;
    if (field === 8) one.name = text(value);
    // Copiado, porque adentro del archivo puede empezar en cualquier lado.
    if (field === 9) one.data = Uint8Array.from(value).buffer;
  }
  return one;
}

/** Las tablas por nombre, y las cuentas en orden, con los nombres de lo que usa cada una. */
export function readModel(file) {
  const tables = new Map();
  const steps = [];
  for (const [field, graph] of fields(file)) {
    if (field !== 7) continue;
    for (const [part, value] of fields(graph)) {
      if (part === 5) {
        const { name, dims, kind, data } = table(value);
        // 1 es «número con coma de 32 bits».
        if (kind === 1 && data) tables.set(name, { dims, data: new Float32Array(data) });
      }
      if (part === 1) {
        const step = { does: "", uses: [] };
        for (const [what, name] of fields(value)) {
          if (what === 1) step.uses.push(text(name));
          if (what === 4) step.does = text(name);
        }
        steps.push(step);
      }
    }
  }
  return { tables, steps };
}
