import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** Cerca de la punta de la pantalla la lista se desliza sola, para llegar a lo que no se ve. */
const EDGE = { top: 130, bottom: 90 };
/** Hasta que el dedo no se corrió esto, quizás solo se apoyó. */
const STILL = 8;
/** Píxeles por cuadro, contra el borde. */
const FASTEST = 14;
/** Lo que tarda en acomodarse al soltarlo, en milisegundos. El mismo número va en `SLIDE`. */
const SETTLE = 160;
const SLIDE = "transform 160ms ease-out";

interface Drag {
  from: number;
  to: number;
  /** Lo que ocupa, para que las demás le hagan lugar. */
  height: number;
}

interface Row {
  top: number;
  height: number;
}

interface Hold {
  pointer: number;
  /** El dedo, en la pantalla: dónde está y dónde se apoyó. */
  y: number;
  first: number;
  /** Dónde se apoyó, contando lo deslizado. */
  start: number;
  /** Dónde empieza y cuánto mide cada una, con la lista quieta. */
  rows: readonly Row[];
  row: HTMLElement;
  from: number;
  to: number;
}

/** Cuánto hay que correr la que se lleva para que quede en el lugar `to`. */
const travel = ({ rows, from }: Hold, to: number) =>
  rows.slice(Math.min(from, to), Math.max(from, to) + (to > from ? 1 : 0)).reduce(
    (sum, { height }, index) =>
      // Para abajo se saltea a las que siguen, y para arriba a las de antes. La propia no se cuenta.
      to > from ? sum + (index === 0 ? 0 : height) : sum - height,
    0,
  );

/** De la lista no se sale: más allá, la página seguiría creciendo para mostrarla. */
function within({ rows, from }: Hold, moved: number): number {
  const [first, own, last] = [rows[0], rows[from], rows.at(-1)] as [Row, Row, Row];
  const lowest = last.top + last.height - own.top - own.height;
  return Math.max(first.top - own.top, Math.min(lowest, moved));
}

/** En qué lugar quedaría si se la soltara ahí: pasa a la siguiente al cruzar su mitad. */
function placeAt({ rows, from }: Hold, moved: number): number {
  const own = rows[from] as Row;
  const [top, bottom] = [own.top + moved, own.top + own.height + moved];
  let to = from;
  for (const [index, row] of rows.entries()) {
    const middle = row.top + row.height / 2;
    if (index < from && top < middle) return index;
    if (index > from && bottom > middle) to = index;
  }
  return to;
}

/**
 * Una lista que se acomoda arrastrando, o con las flechas del teclado. `list` va en la lista, `row` en cada
 * renglón y `handle` en lo que se agarra, que tiene que llevar `touch-none`: si no, el dedo desliza la página.
 */
export function useReorder(onMove: (from: number, to: number) => void) {
  const list = useRef<HTMLOListElement>(null);
  const hold = useRef<Hold | null>(null);
  const frame = useRef(0);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** Al moverla con el teclado, el navegador le saca el foco. */
  const focus = useRef<number | null>(null);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      clearTimeout(settling.current);
    },
    [],
  );
  useEffect(() => {
    if (focus.current === null) return;
    const row = list.current?.children[focus.current];
    focus.current = null;
    row?.querySelector<HTMLElement>("[data-handle]")?.focus();
  });

  const follow = () => {
    const held = hold.current;
    if (!held) return;
    const { y, row, from } = held;
    const over = Math.max(EDGE.top - y, 0) / EDGE.top;
    const under = Math.max(y - (innerHeight - EDGE.bottom), 0) / EDGE.bottom;
    const step = Math.min(1, under) - Math.min(1, over);
    if (step !== 0 && Math.abs(y - held.first) > STILL) scrollBy(0, step * FASTEST);
    const moved = within(held, y + scrollY - held.start);
    row.style.transform = `translateY(${moved}px)`;
    const to = placeAt(held, moved);
    if (to !== held.to) {
      held.to = to;
      setDrag({ from, to, height: held.rows[from]?.height ?? 0 });
    }
    frame.current = requestAnimationFrame(follow);
  };

  const release = (event: PointerEvent, keep: boolean) => {
    const held = hold.current;
    if (held?.pointer !== event.pointerId) return;
    hold.current = null;
    cancelAnimationFrame(frame.current);
    const { row, from } = held;
    const to = keep ? held.to : from;
    row.style.transition = SLIDE;
    row.style.transform = `translateY(${travel(held, to)}px)`;
    if (to !== held.to) setDrag((now) => now && { ...now, to });
    settling.current = setTimeout(() => {
      settling.current = undefined;
      row.style.transition = "";
      row.style.transform = "";
      // Todo en el mismo cuadro: si no, se vería un instante la lista como estaba.
      flushSync(() => {
        setDrag(null);
        if (to !== from) onMove(from, to);
      });
    }, SETTLE);
  };

  return {
    list,
    /** Hay una en el aire. */
    dragging: drag !== null,
    row: (index: number) => {
      if (!drag || index === drag.from) return { "data-held": index === drag?.from || undefined };
      const { from, to, height } = drag;
      const shift =
        index > from && index <= to ? -height : index < from && index >= to ? height : 0;
      return { style: { transform: `translateY(${shift}px)`, transition: SLIDE } };
    },
    handle: (index: number) => ({
      "data-handle": true,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const rows = [...(list.current?.children ?? [])] as HTMLElement[];
        const row = rows[index];
        if (event.button !== 0 || hold.current || settling.current || !row) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const measured = rows.map((one) => {
          const { top, height } = one.getBoundingClientRect();
          return { top: top + scrollY, height };
        });
        hold.current = {
          pointer: event.pointerId,
          y: event.clientY,
          first: event.clientY,
          start: event.clientY + scrollY,
          rows: measured,
          row,
          from: index,
          to: index,
        };
        setDrag({ from: index, to: index, height: measured[index]?.height ?? 0 });
        frame.current = requestAnimationFrame(follow);
      },
      onPointerMove: (event: PointerEvent) => {
        if (hold.current?.pointer === event.pointerId) hold.current.y = event.clientY;
      },
      onPointerUp: (event: PointerEvent) => release(event, true),
      onPointerCancel: (event: PointerEvent) => release(event, false),
      onKeyDown: (event: KeyboardEvent) => {
        const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
        if (!by || hold.current || settling.current) return;
        event.preventDefault();
        const count = list.current?.children.length ?? 0;
        if (index + by < 0 || index + by >= count) return;
        focus.current = index + by;
        onMove(index, index + by);
      },
    }),
  };
}
