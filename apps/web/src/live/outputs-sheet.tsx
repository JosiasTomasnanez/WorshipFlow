import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { arrange, change, isOwn, type Mix, mixedUp, routeOf } from "./mix";
import { MixedUp, OutputRows } from "./output-rows";
import { spread } from "./spread";

interface OutputsSheetProps {
  mix: Mix;
  onChange: (mix: Mix) => void;
  onClose: () => void;
}

/** Por qué canales de la consola sale cada cosa, sin dejar de tocar. */
export function OutputsSheet({ mix, onChange, onClose }: OutputsSheetProps) {
  const [each, setEach] = useState(false);
  const channels = each ? [...mix.groups.filter(isOwn), ...mix.tracks] : mix.groups;
  // La original sale por donde sale el click.
  const rows = channels
    .filter(({ original }) => !original)
    .map((one) => ({ ...one, route: routeOf(mix, one) }));
  return (
    <Sheet
      title="Por dónde sale cada cosa"
      detail={`Los ${mix.outputs} canales de la consola. Lo que elijas para una familia vale para todas las canciones.`}
      onClose={onClose}
    >
      {() => (
        <div className="space-y-4">
          {mix.tracks.length > 0 && (
            <Segments
              label="Qué se ve"
              options={[
                { value: "groups", name: "Grupos" },
                { value: "tracks", name: "De a uno" },
              ]}
              value={each ? "tracks" : "groups"}
              onChange={(value) => setEach(value === "tracks")}
            />
          )}
          <MixedUp names={mixedUp(mix).map(({ name }) => name)} />
          <OutputRows
            rows={rows}
            outputs={mix.outputs}
            taken={mix.taken}
            onChange={(id, route) => onChange(change(mix, id, { route }))}
          />
          <button
            type="button"
            onClick={() => onChange(arrange(mix, spread(mix.outputs, mix.taken)))}
            className="inline-flex min-h-11 items-center gap-2 text-soft"
          >
            <RotateCcw aria-hidden className="size-4.5" />
            Repartir como al principio
          </button>
        </div>
      )}
    </Sheet>
  );
}
