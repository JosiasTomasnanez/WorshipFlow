import { ArrowLeft } from "lucide-react";

interface BackLinkProps {
  href?: string;
  children?: string;
}

export const BackLink = ({ href = "#inicio", children = "Inicio" }: BackLinkProps) => (
  <a href={href} className="-ml-2 inline-flex min-h-11 items-center gap-2 px-2 text-soft">
    <ArrowLeft aria-hidden className="size-5" />
    {children}
  </a>
);
