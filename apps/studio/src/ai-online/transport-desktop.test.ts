import { mockIPC } from "@tauri-apps/api/mocks";
import { expect, it } from "vitest";
import { isStop } from "./problem.ts";
import { desktopTransport } from "./transport-desktop.ts";

type Raw = (data: { index: number; message: ArrayBuffer }) => void;
const internals = () =>
  (window as unknown as { __TAURI_INTERNALS__: { runCallback: (id: number, d: unknown) => void } })
    .__TAURI_INTERNALS__;
const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

it("waits for pieces that arrive after the reply", async () => {
  mockIPC((command, args) => {
    if (command !== "ai_send") return null;
    const { id } = (args as { answer: { id: number } }).answer;
    const run: Raw = (data) => internals().runCallback(id, data);
    run({ index: 0, message: bytes("one ") });
    setTimeout(() => run({ index: 1, message: bytes("two") }), 20);
    return { status: 200, error: null, pieces: 2 };
  });
  let text = "";
  const signal = new AbortController().signal;
  const take = (b: Uint8Array) => {
    text += new TextDecoder().decode(b);
  };
  expect(await desktopTransport().send("message", "{}", take, signal)).toEqual({
    status: 200,
    error: null,
  });
  expect(text).toBe("one two");
});

it("stops the request on the Rust side", async () => {
  const called: string[] = [];
  mockIPC((command) => {
    called.push(command);
    return command === "ai_send" ? new Promise(() => {}) : null;
  });
  const stop = new AbortController();
  const asked = desktopTransport().send("message", "{}", () => {}, stop.signal);
  setTimeout(() => stop.abort(), 10);
  const race = await Promise.race([
    asked.catch((e: unknown) => e),
    new Promise((resolve) => setTimeout(resolve, 1000, "still waiting")),
  ]);
  expect(called).toEqual(["ai_send", "ai_stop"]);
  expect(isStop(race)).toBe(true);
});
