import { describe, expect, it } from "vitest";
import { readCode, readHost } from "./address";

describe("la dirección del equipo al que se sigue", () => {
  it("se escribe como la muestra el otro, o se pega el link", () => {
    expect(readHost("192.168.0.12:7070")).toBe("192.168.0.12:7070");
    expect(readHost(" 192.168.0.12 ")).toBe("192.168.0.12:7070");
    expect(readHost("http://10.0.0.5:7077/#0421")).toBe("10.0.0.5:7077");
    expect(readCode("http://10.0.0.5:7077/#0421")).toBe("0421");
    expect(readCode("10.0.0.5:7077")).toBeNull();
  });

  it("lo que no es de un equipo del wifi no se usa", () => {
    for (const text of [
      "",
      "192.168.0",
      "192.168.0.300:7070",
      "ejemplo.com",
      "1.2.3.4:99999",
      "a b",
    ]) {
      expect(readHost(text), text).toBeNull();
    }
  });
});
