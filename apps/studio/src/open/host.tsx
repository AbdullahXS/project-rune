/** Puts the import window on the page by itself, because files come in on every screen. */
import { createRoot } from "react-dom/client";
import { ImportDialog } from "./ImportDialog.tsx";

let there = false;
export function openHost(): void {
  if (there) return;
  there = true;
  const place = document.createElement("div");
  document.body.append(place);
  createRoot(place).render(<ImportDialog />);
}
