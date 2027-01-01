/** The worker's own file, run with a stand-in for the browser around it. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const SOURCE = readFileSync(resolve(process.cwd(), "src/offline/sw.js"), "utf8");
const ID = "0b9a6c1e-3f6e-4c7a-9f63-5a0c2f6f7d11";

type Handler = (event: Record<string, unknown>) => void;
interface Client {
  url: string;
  focus: ReturnType<typeof vi.fn>;
  postMessage: (message: Record<string, unknown>, ports: MessagePort[]) => void;
}

function worker(windows: Client[] = []) {
  const handlers = new Map<string, Handler>();
  const showNotification = vi.fn(async (_title: string, _options: Record<string, unknown>) => {});
  const openWindow = vi.fn(async (_url: string) => null);
  const self = {
    __FILES__: [],
    __LATER__: [],
    location: new URL("https://studio.example/sw.js"),
    registration: { showNotification },
    clients: { matchAll: async () => windows, openWindow },
    addEventListener: (name: string, handler: Handler) => handlers.set(name, handler),
  };
  new Function("self", SOURCE)(self);
  const fire = async (name: string, event: Record<string, unknown>) => {
    const work: Promise<unknown>[] = [];
    handlers.get(name)?.({ ...event, waitUntil: (p: Promise<unknown>) => work.push(p) });
    await Promise.all(work);
    return work.length;
  };
  return { fire, showNotification, openWindow };
}

const open = (url: string, answers: boolean) => {
  const asked: Record<string, unknown>[] = [];
  const client: Client & { asked: typeof asked } = {
    asked,
    url,
    focus: vi.fn(async () => client),
    postMessage: (message, [port]) => {
      asked.push(message);
      if (answers) port?.postMessage(true);
    },
  };
  return client;
};
const push = (value: unknown) => ({ data: { json: () => value } });
const click = (id: unknown) => ({ notification: { close: vi.fn(), data: { id } } });

afterEach(() => vi.useRealTimers());

it("shows the title and keeps only the id", async () => {
  const w = worker();
  const sent = { id: ID, title: "Due 2027-01-04: Poster", url: "https://evil.example", body: "x" };
  expect(await w.fire("push", push(sent))).toBe(1);
  expect(w.showNotification.mock.calls).toEqual([
    ["Due 2027-01-04: Poster", { tag: ID, icon: "/icon-192.png", data: { id: ID } }],
  ]);
});

it.each([
  ["no message", { data: null }],
  [
    "no JSON",
    {
      data: {
        json: () => {
          throw new SyntaxError();
        },
      },
    },
  ],
  ["an empty one", push({})],
  ["nothing", push(null)],
  ["other types", push({ id: 7, title: ["x"] })],
  ["an address as id", push({ id: "../../evil", title: "  " })],
])("shows something harmless for %s", async (_, event) => {
  const w = worker();
  await w.fire("push", event);
  expect(w.showNotification.mock.calls).toEqual([
    ["Something new in Rune", { tag: "rune", icon: "/icon-192.png", data: { id: "" } }],
  ]);
});

it("opens Rune at the notice when no window is there", async () => {
  const w = worker();
  const event = click(ID);
  await w.fire("notificationclick", event);
  expect(event.notification.close).toHaveBeenCalled();
  expect(w.openWindow.mock.calls).toEqual([[`/studio#/b/notice/${ID}`]]);
});

it.each(["https://evil.example/", "//evil.example", "x/../../y", "", null, undefined, 5])(
  "stays in Rune whatever stands in the notice: %s",
  async (id) => {
    const w = worker();
    await w.fire("notificationclick", click(id));
    expect(w.openWindow.mock.calls).toEqual([["/studio#/"]]);
  },
);

it("uses an open window that agrees, even if the browser won't bring it to the front", async () => {
  const landing = open("https://studio.example/", true);
  const agrees = open("https://studio.example/studio#/b/o1/home", true);
  agrees.focus.mockRejectedValue(new Error("not allowed"));
  const other = open("https://studio.example/studio", true);
  const w = worker([landing, agrees, other]);
  await w.fire("notificationclick", click(ID));
  expect(agrees.asked).toMatchObject([{ type: "rune-notice", hash: `#/b/notice/${ID}` }]);
  expect(agrees.focus).toHaveBeenCalledOnce();
  expect(landing.asked).toEqual([]);
  expect(other.asked).toEqual([]);
  expect(w.openWindow).not.toHaveBeenCalled();
});

it("leaves a window alone that doesn't answer, and opens another", async () => {
  const editor = open("https://studio.example/studio", false);
  const w = worker([editor]);
  await w.fire("notificationclick", click(ID));
  expect(editor.asked).toHaveLength(1);
  expect(editor.focus).not.toHaveBeenCalled();
  expect(w.openWindow).toHaveBeenCalledOnce();
});
