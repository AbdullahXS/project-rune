import { useEffect, useState } from "react";
import type { Design, Opened } from "./pages.ts";

/** Said to the person as it is. */
export class CannotShow extends Error {}

/** Opens a design and gives its files back at the end. `open` must stay the same function. */
export function useDesign(open: (() => Promise<Opened>) | null): {
  design: Design | null;
  problem: string | null;
} {
  const [state, setState] = useState<{ design: Design | null; problem: string | null }>({
    design: null,
    problem: null,
  });
  useEffect(() => {
    if (!open) return;
    let gone = false;
    let close: (() => void) | undefined;
    open().then(
      (opened) => {
        if (gone) return opened.close();
        close = opened.close;
        setState({ design: opened.design, problem: null });
      },
      (error) => {
        const problem =
          error instanceof CannotShow ? error.message : "This design couldn't be loaded.";
        if (!gone) setState({ design: null, problem });
      },
    );
    return () => {
      gone = true;
      close?.();
    };
  }, [open]);
  return state;
}
