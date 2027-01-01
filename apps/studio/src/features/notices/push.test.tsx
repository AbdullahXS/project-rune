import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tauri = vi.hoisted(() => ({ on: false }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => tauri.on,
}));
const media = vi.hoisted(() => ({ apple: false, installed: false }));
vi.mock("../../touch/media.ts", async (original) => ({
  ...(await original<typeof import("../../touch/media.ts")>()),
  get isApple() {
    return media.apple;
  },
  matches: () => media.installed,
}));
/** What the server is told and what it answers. */
const server = vi.hoisted(() => ({
  key: "KEY" as string | null,
  ok: true,
  asked: [] as [string, unknown][],
}));
vi.mock("../../api/client.ts", async (original) => {
  const real = await original<typeof import("../../api/client.ts")>();
  const api = real.createApi({
    baseUrl: "http://test/api",
    fetch: (async (request: Request) => {
      const { pathname } = new URL(request.url);
      const text = await request.text();
      if (!pathname.endsWith("/preferences"))
        server.asked.push([pathname.slice(4), text ? JSON.parse(text) : null]);
      if (pathname.endsWith("/capabilities"))
        return Response.json({ push_key: server.key, email: true });
      if (pathname.endsWith("/preferences"))
        return Response.json({ mention: { in_app: true, email: true } });
      return server.ok
        ? new Response(null, { status: 204 })
        : Response.json({ error: { code: "bad_subscription", message: "" } }, { status: 422 });
    }) as typeof fetch,
  });
  return { ...real, api };
});

import { QueryClientProvider } from "@tanstack/react-query";
import { api } from "../../api/client.ts";
import { queryClient } from "../../business/query.ts";
import { NotificationSettings } from "../account/NotificationSettings.tsx";
import { isOn, obstacle, switchOff, switchOn, watchNotices } from "./push.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A browser with one push subscription at most, as real ones have. */
function browser(permission: NotificationPermission = "default", answer = permission) {
  const state = { permission, answer, key: null as string | null, made: 0, shown: [vi.fn()] };
  const subscription = () =>
    state.key === null
      ? null
      : {
          endpoint: `https://push.example/${state.made}`,
          toJSON: () => ({
            endpoint: `https://push.example/${state.made}`,
            keys: { p256dh: "P", auth: "A" },
          }),
          unsubscribe: async () => {
            state.key = null;
            return true;
          },
        };
  const registration = {
    getNotifications: async () => state.shown.map((close) => ({ close })),
    pushManager: {
      getSubscription: async () => subscription(),
      subscribe: async (o: { userVisibleOnly: boolean; applicationServerKey: string }) => {
        expect(o.userVisibleOnly).toBe(true);
        if (state.key && state.key !== o.applicationServerKey)
          throw new DOMException("another key", "InvalidStateError");
        if (!state.key) state.made++;
        state.key = o.applicationServerKey;
        return subscription();
      },
    },
  };
  const container = Object.assign(new EventTarget(), {
    ready: Promise.resolve(registration) as Promise<unknown>,
    getRegistration: async () => registration,
  });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    get permission() {
      return state.permission;
    },
    requestPermission: async () => {
      state.permission = state.answer;
      return state.permission;
    },
  });
  return { state, container };
}

const signIn = (id: string) =>
  api.session.setState({ status: "signedIn", user: { id } as never }, true);
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const told = () => server.asked.filter(([path]) => path.startsWith("/push"));

let stop: (() => void) | undefined;
beforeEach(() => {
  Object.assign(server, { key: "KEY", ok: true, asked: [] });
  Object.assign(media, { apple: false, installed: false });
  tauri.on = false;
  localStorage.clear();
  window.location.hash = "";
  queryClient.clear();
  signIn("ada");
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
  document.body.replaceChildren();
});

describe("the switch", () => {
  async function shown() {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <NotificationSettings />
        </QueryClientProvider>,
      ),
    );
    await settle();
    return {
      host,
      input: host.querySelector<HTMLInputElement>('input[role="switch"]'),
      text: () => host.textContent ?? "",
      close: () => act(() => root.unmount()),
    };
  }

  it("is off until chosen, asks the browser, and tells the server where to send", async () => {
    const { state } = browser("default", "granted");
    const page = await shown();
    expect(page.input?.checked).toBe(false);
    expect(state.key).toBeNull();
    expect(told()).toEqual([]);

    act(() => page.input?.click());
    await settle();
    expect(page.input?.checked).toBe(true);
    const row = { endpoint: "https://push.example/1", keys: { p256dh: "P", auth: "A" } };
    expect(told()).toEqual([["/push/browsers", row]]);
    expect(state.key).toBe("KEY");

    act(() => page.input?.click());
    await settle();
    expect(page.input?.checked).toBe(false);
    expect(told().at(-1)).toEqual(["/push/browsers/remove", { endpoint: row.endpoint }]);
    expect(state.key).toBeNull();
    page.close();
  });

  it("stays off and says why when the browser or the server refuses", async () => {
    browser("default", "default");
    let page = await shown();
    act(() => page.input?.click());
    await settle();
    expect(page.input?.checked).toBe(false);
    expect(page.text()).toMatch(/stay off until the browser may show them/);
    page.close();

    const { state } = browser("default", "granted");
    server.ok = false;
    page = await shown();
    act(() => page.input?.click());
    await settle();
    expect(page.input?.checked).toBe(false);
    expect(page.text()).toMatch(/Try another browser/);
    expect(state.key).toBeNull(); // nothing half switched on is left behind
    page.close();
  });

  it("speaks of no server and no email in the workspace on this computer", async () => {
    const columns = (host: HTMLElement) =>
      [...host.querySelectorAll("th")].map((cell) => cell.textContent);
    const before = await shown();
    expect(columns(before.host)).toEqual(["When", "In the app", "Email"]);
    before.close();

    tauri.on = true;
    vi.stubGlobal("__RUNE_LOCAL_PORT__", 4100);
    localStorage.setItem("rune.server", "this-computer");
    const { host, input, text, close } = await shown();
    expect(columns(host)).toEqual(["When", "In the app"]);
    expect(host.querySelectorAll("tbody td")).toHaveLength(2);
    expect(input).toBeNull();
    expect(text()).not.toMatch(/server|email|closed/i);
    close();
  });

  it("asks for patience while the app is still being stored", async () => {
    const { container } = browser("granted");
    container.ready = new Promise<never>(() => {});
    vi.useFakeTimers();
    const answer = switchOn("ada", "KEY");
    await vi.advanceTimersByTimeAsync(15_000);
    vi.useRealTimers();
    expect(await answer).toMatch(/Try again in a minute/);
    expect(isOn("ada")).toBe(false);
    expect(told()).toEqual([]);
  });

  it.each([
    ["a server without a key", /This server sends no notices/, () => (server.key = null)],
    ["the app", /only while Rune is open/, () => (tauri.on = true)],
    ["a browser that blocks them", /blocks notices from Rune/, () => browser("denied")],
    [
      "an iPhone's browser",
      /home screen/,
      () => {
        media.apple = true;
        vi.stubGlobal("PushManager", undefined);
        Reflect.deleteProperty(window, "PushManager");
      },
    ],
    ["an old browser", /can't show notices/, () => Reflect.deleteProperty(window, "PushManager")],
  ])("is not there for %s, and the reason is", async (_, words, make) => {
    browser();
    make();
    const page = await shown();
    expect(page.input).toBeNull();
    expect(page.text()).toMatch(words);
    page.close();
  });
});

describe("whose notices they are", () => {
  it("are one person's: signing out ends them without the server", async () => {
    const { state } = browser("granted");
    stop = watchNotices();
    expect(await switchOn("ada", "KEY")).toBeNull();
    expect(isOn("ada")).toBe(true);
    expect(isOn("bob")).toBe(false);
    server.asked = [];
    api.endSession();
    await settle();
    expect(state.key).toBeNull();
    expect(state.shown[0]).toHaveBeenCalled(); // what still stood on the screen is gone too
    expect(isOn("ada")).toBe(false);
    expect(told()).toEqual([]);
  });

  it("end when somebody else signs in without the first one signing out", async () => {
    const { state } = browser("granted");
    await switchOn("ada", "KEY");
    stop = watchNotices();
    await settle();
    expect(state.key).toBe("KEY");
    signIn("bob");
    await settle();
    expect(state.key).toBeNull();
    expect(isOn("bob")).toBe(false);
  });

  it.each([
    ["switched on", () => void switchOn("ada", "KEY")],
    [
      "renewed at the start",
      () => {
        localStorage.setItem("rune.notices.closed", "ada");
        signIn("ada");
      },
    ],
  ])("never go to whoever signs in while they are being %s", async (_, begin) => {
    const { state, container } = browser("granted");
    const { ready } = container;
    let finish = () => {};
    container.ready = new Promise<void>((done) => {
      finish = done;
    }).then(() => ready);
    stop = watchNotices();
    begin();
    await settle();
    signIn("bob");
    await settle();
    finish();
    await settle();
    expect(told()).toEqual([]);
    expect(state.key).toBeNull();
    expect(isOn("bob")).toBe(false);
  });

  it("wait while it is not known who is signed in", async () => {
    const { state } = browser("granted");
    await switchOn("ada", "KEY");
    api.session.setState({ status: "unknown", user: null }, true);
    stop = watchNotices();
    await settle();
    expect(state.key).toBe("KEY");
  });

  it("are made good at the next start: a lost address, a new key of the server", async () => {
    const { state } = browser("granted");
    await switchOn("ada", "KEY");
    state.key = null; // the browser let it run out
    server.asked = [];
    stop = watchNotices();
    await settle();
    signIn("ada"); // every renewed sign-in says so again
    await settle();
    expect(told()).toHaveLength(1);
    expect(told()[0]).toMatchObject(["/push/browsers", { endpoint: "https://push.example/2" }]);

    stop();
    server.key = "NEW";
    stop = watchNotices();
    await settle();
    expect(state.key).toBe("NEW");
    await switchOff();
    expect(isOn("ada")).toBe(false);
  });

  it("cost nothing for whoever never switched them on", async () => {
    const { state } = browser("granted");
    stop = watchNotices();
    await settle();
    expect(server.asked).toEqual([]);
    expect(state.made).toBe(0);
  });
});

describe("a click", () => {
  const send = (container: EventTarget, data: unknown) => {
    const answer = vi.fn();
    const event = new MessageEvent("message", { data });
    Object.defineProperty(event, "ports", { value: [{ postMessage: answer }] });
    container.dispatchEvent(event);
    return answer;
  };
  const hash = "#/b/notice/n1";
  const message = () => ({ type: "rune-notice", hash, until: Date.now() + 300 });

  it.each(["", "#/", "#/b/o1/home"])("is taken by the window at %j", (at) => {
    const { container } = browser("granted");
    window.location.hash = at;
    stop = watchNotices();
    expect(send(container, message())).toHaveBeenCalledWith(true);
    expect(window.location.hash).toBe(hash);
  });

  it("leaves an open design alone, and ignores what is late or not ours", () => {
    const { container } = browser("granted");
    stop = watchNotices();
    window.location.hash = "#/p/p1";
    expect(send(container, message())).not.toHaveBeenCalled();
    window.location.hash = "#/";
    for (const data of [
      { ...message(), until: Date.now() - 1 },
      { ...message(), until: undefined },
      { ...message(), type: "other" },
      { ...message(), hash: "https://evil.example" },
      null,
    ])
      expect(send(container, data)).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("#/");
  });
});

it("knows why this browser can't", () => {
  expect(obstacle()).toMatch(/can't show notices/);
  browser();
  expect(obstacle()).toBeNull();
});
