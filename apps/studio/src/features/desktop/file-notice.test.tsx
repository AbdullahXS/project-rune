// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FileNotice } from "./FileNotice.tsx";
import { projectFiles } from "./project-file.ts";

const file = {
  name: "Shop.rune",
  folder: "E:\\",
  now: "ready",
  version: "",
} as const;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  root = createRoot(place);
  projectFiles.store.setState({ files: { d_1: file }, problems: {} });
  await act(async () => root.render(<FileNotice />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const alert = () => document.querySelector('[role="alert"]');
const fail = (said: string) =>
  act(async () => projectFiles.store.setState({ problems: { d_1: said } }));

it("says which file is behind and why, once for each reason", async () => {
  expect(alert()).toBeNull();
  await fail("Another program has this file open.");
  expect(alert()?.textContent).toContain("Shop.rune is not up to date");
  expect(alert()?.textContent).toContain("Another program has this file open.");
  expect(alert()?.textContent).toContain("Everything is saved in Rune.");

  const dismiss = [...document.querySelectorAll("button")].find((b) => b.textContent === "Dismiss");
  await act(async () => dismiss?.click());
  expect(alert()).toBeNull();
  await fail("Another program has this file open.");
  expect(alert()).toBeNull();
  await act(async () => projectFiles.store.setState({ problems: {} }));
  await fail("Another program has this file open.");
  expect(alert()).not.toBeNull();
  await fail("The folder of this file is not there.");
  expect(alert()?.textContent).toContain("not there");
});
