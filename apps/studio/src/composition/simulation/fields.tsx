import type { Composition, Layer } from "@rune/document";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { Line, PropLine } from "../inspector/parts.tsx";
import type { Prop } from "../properties.ts";
import { NumberField } from "../ValueFields.tsx";
import { simulationProps } from "./props.ts";

type Limits = { min: number; max: number; scale?: number; step?: number; unit?: string };
type Whole = Limits & { whole?: boolean };

/** How the parts of a particle or smoke layer are read and written. */
export function useLayerFields(comp: Composition, layer: Layer) {
  const session = useSession();
  const props = simulationProps(layer);
  const disabled = Boolean(layer.locked);
  const op = (path: string, value?: unknown) => setOp(comp, layer.id, `props.${path}`, value);
  return {
    disabled,
    op,
    set: (path: string, value: unknown, label: string) => session.run([op(path, value)], label),
    /** The rows of animated values, in the order asked for; those that do not exist are left out. */
    rows: (...paths: string[]) =>
      paths.flatMap((path) => {
        const prop = props.find((p) => p.path === `props.${path}`);
        return prop ? [<PropLine key={path} layerId={layer.id} prop={prop as Prop} />] : [];
      }),
    number: (path: string, label: string, value: number, { whole, ...limits }: Whole) => (
      <Line label={label}>
        <NumberField
          label={label}
          value={value}
          {...limits}
          disabled={disabled}
          onValue={(v, edit) =>
            edit.apply([op(path, whole ? Math.round(v) : v)], `${layer.id}:${path}`)
          }
        />
      </Line>
    ),
    /** From and to. Each keeps the other from ending up on the wrong side. */
    range: (path: string, label: string, [from, to]: readonly [number, number], limits: Limits) => (
      <Line label={label}>
        <span className="num-pair">
          <NumberField
            label={`${label} from`}
            value={from}
            {...limits}
            disabled={disabled}
            onValue={(v, edit) =>
              edit.apply([op(path, [v, Math.max(v, to)])], `${layer.id}:${path}`)
            }
          />
          <NumberField
            label={`${label} to`}
            value={to}
            {...limits}
            disabled={disabled}
            onValue={(v, edit) =>
              edit.apply([op(path, [Math.min(v, from), v])], `${layer.id}:${path}`)
            }
          />
        </span>
      </Line>
    ),
  };
}
