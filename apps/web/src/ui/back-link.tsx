import { ArrowLeft } from "lucide-react";

export function BackLink() {
  return (
    <a href="#inicio" className="-ml-2 inline-flex min-h-11 items-center gap-2 px-2 text-soft">
      <ArrowLeft aria-hidden className="size-5" />
      Inicio
    </a>
  );
}
