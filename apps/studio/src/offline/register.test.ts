import { afterEach, expect, it, vi } from "vitest";
import { registerServiceWorker } from "./register.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

it.each(["complete", "interactive"] as const)("registers once when the page is %s", (state) => {
  vi.stubEnv("PROD", true);
  const register = vi.fn(async () => undefined);
  const container = Object.assign(new EventTarget(), { register });
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
  vi.spyOn(document, "readyState", "get").mockReturnValue(state);
  registerServiceWorker();
  expect(register).toHaveBeenCalledTimes(state === "complete" ? 1 : 0);
  window.dispatchEvent(new Event("load"));
  expect(register).toHaveBeenCalledTimes(1);
});
