import { Button } from "../ui/primitives.tsx";
import type { Working } from "./ai.ts";

export function Progress({ working, onCancel }: { working: Working; onCancel: () => void }) {
  const { label, share } = working;
  return (
    <div className="lai-progress">
      <div
        className="lai-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(share !== null && { "aria-valuenow": Math.round(share * 100) })}
        data-unknown={share === null ? "" : undefined}
      >
        <span style={{ width: `${share === null ? 30 : Math.max(2, share * 100)}%` }} />
      </div>
      <span className="lai-label">{label}</span>
      <Button variant="ghost" onPress={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
