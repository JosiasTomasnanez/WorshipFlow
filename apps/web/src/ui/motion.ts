/** Cómo se deslizan las listas: de golpe si el equipo tiene pedido menos movimiento. */
export const glide = (): ScrollBehavior =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
