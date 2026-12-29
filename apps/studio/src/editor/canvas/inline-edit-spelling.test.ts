import { expect, it } from "vitest";
import { beginInlineEdit } from "./inline-edit.ts";

it("checks the spelling of a label while it is written, and leaves the page as it was", () => {
  const el = document.body.appendChild(document.createElement("button"));
  el.textContent = "Order braed";
  const edit = beginInlineEdit({
    el,
    type: "button",
    spelling: true,
    onCommit: () => {},
    onEnd: () => {},
  });
  expect(el.getAttribute("spellcheck")).toBe("true");
  edit.end(false);
  expect(el.hasAttribute("spellcheck")).toBe(false);
  el.remove();
});
