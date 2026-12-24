import { useMemo } from "react";
import { encode } from "uqr";

/** Una dirección dibujada, para que la abra la cámara de cualquier celu. */
export function Qr({ address }: { address: string }) {
  const { size, dots } = useMemo(() => {
    // El borde blanco es parte del dibujo: sin él, algunas cámaras no lo encuentran.
    const { size, data } = encode(address, { ecc: "M", border: 3 });
    const filled = data.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : [])),
    );
    return { size, dots: filled.join("") };
  }, [address]);
  return (
    <svg
      role="img"
      aria-label="Código para escanear con la cámara"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="aspect-square w-full max-w-68 rounded-2xl bg-white"
    >
      <path d={dots} fill="#000" />
    </svg>
  );
}
