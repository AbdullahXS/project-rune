import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MOST_AT_ONCE, type PlaySource, usePlayAddress } from "./play.ts";

const root = createRoot(document.createElement("div"));
let seen: ReturnType<typeof usePlayAddress>;
function Probe({ film, source }: { film: string; source: PlaySource }) {
  seen = usePlayAddress(film, source);
  return null;
}
const show = (film: string, source: PlaySource) =>
  act(async () => root.render(<Probe film={film} source={source} />));
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => root.render(null));
  vi.useRealTimers();
});

it("keeps the address of the player while the ticket goes on", async () => {
  const ask = vi.fn(async (_film: string, current: string | null) => ({
    ticket: current ?? "one",
    seconds: 900,
  }));
  await show("f1", { ask, address: (t) => `/api/play/${t}` });
  expect(seen.found?.url).toBe("/api/play/one");
  await pass(4 * 60_000);
  expect(ask).toHaveBeenCalledTimes(1);
  await pass(2 * 60_000);
  expect(ask).toHaveBeenLastCalledWith("f1", "one");
  expect(seen.found?.url).toBe("/api/play/one");
});

it("does not stop a film because one renewal got lost", async () => {
  let online = true;
  const ask = vi.fn(async () => (online ? { ticket: "one", seconds: 900 } : null));
  await show("f1", { ask, address: (t) => `/api/play/${t}` });
  online = false;
  await pass(6 * 60_000);
  expect(ask.mock.calls.length).toBeGreaterThan(1);
  expect(seen.found?.url).toBe("/api/play/one");
});

it("gets another address when the player could not go on, and says when there is none", async () => {
  const tickets = ["one", "two"];
  const ask = vi.fn(async () => {
    const ticket = tickets.shift();
    return ticket ? { ticket, seconds: 900 } : null;
  });
  await show("f1", { ask, address: (t) => `/api/play/${t}` });
  await act(async () => seen.renew());
  expect(ask).toHaveBeenLastCalledWith("f1", null);
  expect(seen.found?.url).toBe("/api/play/two");
  await act(async () => seen.renew());
  expect(seen.found).toEqual({ film: "f1", url: null });
});

describe("a film from another address", () => {
  const FAR = "https://api.example/play/one";
  const far: PlaySource = {
    ask: async () => ({ ticket: "one", seconds: 900 }),
    address: () => FAR,
  };
  /** The content policy as the browser applies it to a player. */
  const policy = (allows: boolean) => {
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      queueMicrotask(() => this.dispatchEvent(new Event(allows ? "loadedmetadata" : "error")));
    });
  };
  const server = (bytes: number) => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const fetched = vi.fn(async (_url: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return {
        ok: true,
        headers: new Headers({ "content-length": `${bytes}` }),
        blob: async () => new Blob(["film"]),
      };
    });
    vi.stubGlobal("fetch", fetched);
    URL.createObjectURL = () => "blob:film";
    URL.revokeObjectURL = () => {};
    return { fetched, signals };
  };
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("is played from there in parts when the content policy lets it", async () => {
    policy(true);
    const { fetched } = server(10);
    await show("f1", far);
    expect(seen.found).toEqual({ film: "f1", url: FAR });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is loaded whole when it is small, and not at all when it is large", async () => {
    policy(false);
    server(10);
    await show("f1", far);
    expect(seen.found).toEqual({ film: "f1", url: "blob:film" });
    const { signals } = server(MOST_AT_ONCE + 1);
    await show("f2", far);
    expect(seen.found).toEqual({ film: "f2", url: null, tooLarge: true });
    expect(signals[0]?.aborted).toBe(true);
  });
});
