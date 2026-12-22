import { type LucideIcon, Play, Power, Repeat, SkipForward, Square, Waves } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { press } from "../ui/press";
import type { View } from "./look";
import type { Stage } from "./stage";

interface ControlsProps {
  view: View;
  stage: Stage | null;
  loading: string | null;
  problem: string | null;
  open: () => void;
  /** No queda ninguna parte por delante. */
  last: boolean;
}

/** Solo lo que sirve en cada momento, siempre en el mismo lugar. */
export function Controls(props: ControlsProps) {
  return (
    <div className="grid grid-cols-2 gap-2.5 [grid-area:controls] sm:grid-cols-4 flat:grid-cols-2 tight:gap-2">
      <Options {...props} />
    </div>
  );
}

function Options({ view, stage, loading, problem, open, last }: ControlsProps) {
  if (!stage) {
    return (
      <>
        {problem && <p className="col-span-full text-soft">{problem}</p>}
        {/* Espera al clic: es lo que el navegador acepta para empezar a sonar. */}
        <Big icon={Play} main wide disabled={loading !== null} onClick={open}>
          {loading ?? (problem ? "Probar de nuevo" : "Cargar la canción")}
        </Big>
      </>
    );
  }
  if (view.mode === "waiting") {
    return (
      <>
        <Big icon={Play} main wide {...press(() => stage.start())}>
          Empezar
        </Big>
        <Big icon={Waves} wide {...press(() => stage.padOnly())}>
          Solo pad
        </Big>
      </>
    );
  }
  if (view.mode === "padOnly") {
    return (
      <Big icon={Power} wide {...press(() => stage.silencePad())}>
        Apagar el pad
      </Big>
    );
  }
  if (view.ending) {
    return (
      <Big icon={Play} main wide {...press(() => stage.keepPlaying())}>
        Seguir tocando
      </Big>
    );
  }
  return (
    <>
      <Big
        icon={Repeat}
        main={view.repeating}
        aria-pressed={view.repeating}
        {...press(() => stage.toggleRepeat())}
      >
        {view.repeating ? "Repitiendo" : "Repetir"}
      </Big>
      <Big
        icon={SkipForward}
        disabled={last || view.mode === "countIn"}
        {...press(() => stage.next())}
      >
        Siguiente ya
      </Big>
      <Big icon={Waves} {...press(() => stage.padOnly())}>
        Solo pad
      </Big>
      <Big icon={Square} {...press(() => stage.finish())}>
        Terminar
      </Big>
    </>
  );
}

interface BigProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon;
  main?: boolean;
  wide?: boolean;
  children: ReactNode;
}

/** Un botón que se acierta sin mirar. */
function Big({ icon: Icon, main, wide, children, ...rest }: BigProps) {
  const colors = main ? "bg-bright text-ground" : "bg-raised text-ink";
  return (
    <button
      type="button"
      className={`flex min-h-18 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-lg leading-tight font-bold transition active:scale-[0.97] disabled:opacity-55 flat:text-sm tight:min-h-14 tiny:min-h-12 tight:flex-row tight:gap-2 tight:text-base ${wide ? "col-span-2" : ""} ${colors}`}
      {...rest}
    >
      <Icon aria-hidden className="size-7 shrink-0 tight:size-6" />
      {children}
    </button>
  );
}
