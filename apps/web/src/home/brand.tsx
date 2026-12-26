import { Logo } from "../ui/logo";
import { SavedOffline } from "./status";

/** Cómo se llama la app, y si ya se puede contar con ella sin internet. */
export const Brand = () => (
  <div className="min-w-0">
    <h1 className="flex items-center gap-2.5 text-2xl leading-none font-bold tracking-[-0.045em] sm:text-[1.75rem]">
      <Logo className="h-6 shrink-0 sm:h-7" />
      <span data-word>WorshipFlow</span>
    </h1>
    <SavedOffline />
  </div>
);
