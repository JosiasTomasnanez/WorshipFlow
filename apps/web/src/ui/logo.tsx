/** Las cinco barras de `public/icon.svg`, sin el fondo. */
const BARS = [
  { tone: "verse", x: 0, y: 102, height: 132 },
  { tone: "verse", x: 80, y: 22, height: 292 },
  { tone: "chorus", x: 160, y: 66, height: 204 },
  { tone: "chorus", x: 240, y: 0, height: 336 },
  { tone: "bridge", x: 320, y: 102, height: 132 },
];

export const Logo = ({ className }: { className: string }) => (
  <svg aria-hidden data-logo viewBox="0 0 372 336" className={className}>
    {BARS.map((bar, index) => (
      <rect
        key={bar.x}
        data-tone={bar.tone}
        x={bar.x}
        y={bar.y}
        width={52}
        height={bar.height}
        rx={26}
        style={{ animationDelay: `${index * 70}ms` }}
        className="logo-bar fill-bright"
      />
    ))}
  </svg>
);
