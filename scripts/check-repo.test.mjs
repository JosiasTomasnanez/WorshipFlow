import { describe, expect, it } from "vitest";
import { audioIn, secretIn } from "./check-repo.mjs";

// Se arman acá, en pedazos: escritas enteras las frenaría el propio control.
const VALUE = ["a8Kd03hQz", "Lm29xVbT", "71pRwYcE", "56uNsGf0", "JtZq1"].join("");
const HEX = ["9f86d081884c", "7d659a2feaa0", "c55ad015a3bf"].join("");

describe("control de claves", () => {
  it.each([
    `CLOUDFLARE_API_TOKEN="${VALUE}"`,
    `CLOUDFLARE_API_TOKEN=${VALUE}`,
    `  cloudflare_api_token: ${VALUE}`,
    `R2_SECRET_ACCESS_KEY=${HEX}`,
    `"apiToken": "${VALUE}"`,
    `const password = '${VALUE}';`,
    `curl -H "Authorization: Bearer ${VALUE}"`,
    `AWS=${["AK", "IA", "Z7Q2M4N8P1R5T9V3"].join("")}`,
    `gh${"p_"}${HEX}`,
  ])("frena %s", (text) => {
    expect(secretIn(text)).not.toBeNull();
  });

  it.each([
    `CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}`,
    "const token = readToken(request.headers.authorization);",
    `ANDROID_KEY_PASSWORD=\${ANDROID_KEY_PASSWORD:-de-prueba}`,
    `"integrity": "sha512-${VALUE}${VALUE}=="`,
    `key: motor-\${{ hashFiles('Cargo.lock') }}`,
    "secret: una palabra que se dice al entrar",
  ])("deja pasar %s", (text) => {
    expect(secretIn(text)).toBeNull();
  });
});

describe("control de audio", () => {
  const bytes = (text) => Buffer.from(text.padEnd(16, "\0"), "latin1");

  it.each([
    ["WAV", "RIFF\x24\x08\0\0WAVEfmt "],
    ["FLAC", "fLaC\0\0\0\x22"],
    ["MP3", "ID3\x04"],
    ["MP3", "\xff\xfb\x90\x64"],
    ["AAC", "\xff\xf1\x50\x80"],
    ["M4A", "\0\0\0\x20ftypM4A "],
    ["AIFF", "FORM\0\0\x10\0AIFFCOMM"],
    ["ZIP", "PK\x03\x04"],
  ])("reconoce un %s aunque le cambien el nombre", (name, head) => {
    expect(audioIn(bytes(head))).toBe(name);
  });

  it("no confunde un texto ni una imagen", () => {
    expect(audioIn(bytes("import { expect }"))).toBeNull();
    expect(audioIn(bytes("\x89PNG\r\n\x1a\n"))).toBeNull();
    expect(audioIn(bytes("\xff\xd8\xff\xe0"))).toBeNull();
    expect(audioIn(bytes("\xff\xfeh\0o\0l\0a\0"))).toBeNull();
  });
});
