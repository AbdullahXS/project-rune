import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { LegalLinks } from "./LegalLinks.tsx";

const server = vi.hoisted(() => ({ legal: { privacy: "", terms: "", contact: "" } }));
vi.mock("../../api/client.ts", () => ({ api: {} }));
vi.mock("../../api/endpoints.ts", () => ({
  createEndpoints: () => ({
    capabilities: async () => ({ ok: true, data: { legal: server.legal } }),
  }),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const links = async () => {
  const host = document.createElement("div");
  root = createRoot(host);
  await act(async () => root.render(<LegalLinks />));
  return [...host.querySelectorAll("a")].map((a) => `${a.textContent} ${a.getAttribute("href")}`);
};
afterEach(() => act(() => root.unmount()));

it("links to what was entered, and to nothing else", async () => {
  expect(await links()).toEqual([]);
  act(() => root.unmount());
  server.legal = { privacy: "https://example.com/p", terms: "", contact: "help@example.com" };
  expect(await links()).toEqual([
    "Privacy https://example.com/p",
    "Contact mailto:help@example.com",
  ]);
});
