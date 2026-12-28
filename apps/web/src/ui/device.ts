/** Los iPad se presentan como Mac; los delata la pantalla táctil. */
export const isApple = (agent: string, touch: number) =>
  /iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1);

/** Qué equipo es, y qué navegador, como «iPhone, Safari 18.2». */
export function deviceName(agent: string, touch: number): string {
  const system = /iPhone/.test(agent)
    ? "iPhone"
    : isApple(agent, touch)
      ? "iPad"
      : (/Android \d+/.exec(agent)?.[0] ??
        (/Windows/.test(agent) ? "Windows" : /Mac/.test(agent) ? "Mac" : "Linux"));
  // El orden importa: casi todos dicen ser también Chrome o Safari.
  const browsers: [string, RegExp][] = [
    ["Edge", /Edg(?:A|iOS)?\/(\d+)/],
    ["Opera", /OPR\/(\d+)/],
    ["Samsung Internet", /SamsungBrowser\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/([\d.]+)/],
  ];
  for (const [name, pattern] of browsers) {
    const version = pattern.exec(agent)?.[1];
    if (version) return `${system}, ${name} ${version}`;
  }
  return system;
}
