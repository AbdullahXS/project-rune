import { Children, isValidElement, type ReactNode } from "react";
import { useEditor } from "../editor/store-context.tsx";
import { workspaceOf } from "./registry.ts";
import { setupOf } from "./setup.ts";

/** Puts the sections this kind of work uses most on top. The others keep their order. */
export function SectionOrder({ children }: { children: ReactNode }) {
  const first: readonly string[] = setupOf(useEditor((s) => workspaceOf(s.doc).id)).inspector;
  const rank = (child: ReactNode) => {
    const name = isValidElement<{ name?: string }>(child) ? child.props.name : undefined;
    const at = first.indexOf(name ?? "");
    return at < 0 ? first.length : at;
  };
  return Children.toArray(children).sort((a, b) => rank(a) - rank(b));
}
