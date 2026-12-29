import { beforeEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type { SessionState } from "./client.ts";

const app = vi.hoisted(() => ({ here: true, said: [] as unknown[], late: 0 }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => app.here,
  invoke: async (name: string, what: { server: string | null }) => {
    const wait = app.late;
    app.late = 0;
    await new Promise((next) => setTimeout(next, wait));
    app.said.push([name, what.server]);
  },
}));

const user = { id: "1" } as unknown as NonNullable<SessionState["user"]>;
const load = async () => {
  vi.resetModules();
  return import("./films-from.ts");
};

beforeEach(() => {
  app.here = true;
  app.said = [];
  app.late = 0;
  localStorage.clear();
});

test("the server is named when somebody signs in, and taken back when they sign out", async () => {
  const { followSignIn, filmsFrom } = await load();
  localStorage.setItem("rune.server", "https://studio.example/api");
  const session = createStore<SessionState>(() => ({ status: "unknown", user: null }));
  followSignIn(session);
  session.setState({ status: "signedIn", user }, true);
  session.setState({ status: "signedIn", user: { ...user } }, true);
  session.setState({ status: "signedOut", user: null }, true);
  await filmsFrom("https://other.example/api");
  expect(app.said).toEqual([
    ["films_from", "https://studio.example/api"],
    ["films_from", null],
    ["films_from", "https://other.example/api"],
  ]);
});

test("the last word stays, however long the one before takes", async () => {
  const { filmsFrom } = await load();
  app.late = 50;
  void filmsFrom(null);
  await filmsFrom("https://other.example");
  expect(app.said.at(-1)).toEqual(["films_from", "https://other.example"]);
});

test("without internet, and in a browser, nothing is said", async () => {
  const { followSignIn, filmsFrom } = await load();
  followSignIn(createStore<SessionState>(() => ({ status: "unknown", user: null })));
  app.here = false;
  const session = createStore<SessionState>(() => ({ status: "signedIn", user }));
  followSignIn(session);
  await filmsFrom("https://studio.example");
  expect(app.said).toEqual([]);
});
