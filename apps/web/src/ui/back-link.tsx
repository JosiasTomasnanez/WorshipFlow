import { ArrowLeft } from "lucide-react";

interface BackLinkProps {
  href?: string;
  /** Si la pantalla de antes es otro paso de esta misma. */
  onClick?: () => void;
  children?: string;
}

export const BackLink = ({ href = "#inicio", onClick, children = "Inicio" }: BackLinkProps) => (
  <a
    href={href}
    onClick={onClick}
    className="-ml-2 inline-flex min-h-11 items-center gap-2 px-2 text-soft"
  >
    <ArrowLeft aria-hidden className="size-5" />
    {children}
  </a>
);
