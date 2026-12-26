import type { LucideIcon } from "lucide-react";

interface TileProps {
  href: string;
  icon: LucideIcon;
  tone: string;
  title: string;
  /** Lo que hay para hacer ahí. */
  news?: string | undefined;
}

/** Una de las otras cosas que hace la app, para llegar sin que tape a las canciones. */
export const Tile = ({ href, icon: Icon, tone, title, news }: TileProps) => (
  <a
    href={href}
    data-tone={tone}
    className="key flex min-h-24 min-w-0 flex-col items-center justify-center gap-2 rounded-2xl px-1.5 py-3 text-center transition-[filter,scale] duration-200 hover:brightness-120 active:scale-[0.96] tight:min-h-18 tight:gap-1.5 tight:py-2 flat:min-h-13 flat:flex-row flat:gap-2.5 flat:py-1.5"
  >
    <Icon aria-hidden className="size-6 shrink-0 text-bright" />
    <span className="text-[0.8125rem] leading-[1.15] text-pretty">
      {title}
      {news && (
        <>
          {" "}
          <span className="mt-0.5 block text-bright">{news}</span>
        </>
      )}
    </span>
  </a>
);
