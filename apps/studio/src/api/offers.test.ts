import { afterEach, beforeEach, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ on: false }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri.on, invoke: vi.fn() }));

/** What the app offers, asked in an app that has just started. */
async function offers(linked = false) {
  vi.resetModules();
  const { foundLinked, hasWorkspace, offersServer, reachesOthers } = await import("./server.ts");
  if (linked) foundLinked();
  return { server: offersServer(), workspace: hasWorkspace(), others: reachesOthers() };
}
const NOTHING = { server: false, workspace: false, others: false };
const EVERYTHING = { server: true, workspace: true, others: true };
/** The Windows app; its service answers at this port. */
const windows = (port = 4123) => {
  tauri.on = true;
  vi.stubGlobal("__RUNE_LOCAL_PORT__", port);
};

beforeEach(() => {
  tauri.on = false;
  localStorage.clear();
  vi.stubEnv("VITE_RUNE_SERVER", undefined);
  vi.stubEnv("VITE_API_URL", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("offers nothing as people get it, in the browser and on Windows", async () => {
  expect(await offers()).toEqual(NOTHING);
  windows();
  expect(await offers()).toEqual(NOTHING);
});

it("offers everything in a build for a server", async () => {
  vi.stubEnv("VITE_RUNE_SERVER", "1");
  expect(await offers()).toEqual(EVERYTHING);
  windows();
  expect(await offers()).toEqual(EVERYTHING);
  vi.stubEnv("VITE_RUNE_SERVER", undefined);
  vi.stubEnv("VITE_API_URL", "https://studio.example/api");
  expect(await offers()).toEqual(EVERYTHING);
});

it("takes nothing from somebody who uses a server", async () => {
  // In the browser: projects with a copy there, or an organisation that was open.
  expect(await offers(true)).toEqual(EVERYTHING);
  localStorage.setItem("rune.business.org", "o1");
  expect(await offers()).toEqual(EVERYTHING);
  localStorage.clear();
  // In the app: the address that was chosen, or copies although the address was lost.
  windows();
  expect(await offers(true)).toEqual(EVERYTHING);
  localStorage.setItem("rune.server", "https://studio.example/api");
  expect(await offers()).toEqual(EVERYTHING);
});

it("takes no broken address for a server", async () => {
  windows();
  localStorage.setItem("rune.server", "http://studio.example");
  expect(await offers()).toEqual(NOTHING);
});

it("knows the workspace on this computer from a server", async () => {
  windows();
  localStorage.setItem("rune.server", "this-computer");
  localStorage.setItem("rune.business.org", "o1");
  const own = { server: false, workspace: true, others: false };
  expect(await offers()).toEqual(own);
  // Its projects are linked to it, and to nothing else: also after it was closed.
  expect(await offers(true)).toEqual(own);
  (await import("./local.ts")).forgetLocal();
  expect(await offers(true)).toEqual(NOTHING);
  // Links and invitations lead nowhere from there, whatever the build is for.
  localStorage.setItem("rune.server", "this-computer");
  vi.stubEnv("VITE_RUNE_SERVER", "1");
  expect(await offers()).toEqual({ server: true, workspace: true, others: false });
});

const Asks = ({ server }: { server: typeof import("./server.ts") }) =>
  server.useOffer(server.offersServer) ? "server" : "nothing";

it("tells those who asked once linked projects are found", async () => {
  vi.resetModules();
  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const server = await import("./server.ts");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const place = document.createElement("div");
  const root = createRoot(place);
  act(() => root.render(createElement(Asks, { server })));
  expect(place.textContent).toBe("nothing");
  act(server.foundLinked);
  expect(place.textContent).toBe("server");
  act(() => root.unmount());
});
