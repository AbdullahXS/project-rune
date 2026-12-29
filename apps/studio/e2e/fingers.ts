/** Real touch input: what the browser makes of fingers on a screen, not made-up events. */
import type { CDPSession, Locator, Page } from "@playwright/test";

export interface At {
  x: number;
  y: number;
}
const sessions = new WeakMap<Page, CDPSession>();
async function session(page: Page): Promise<CDPSession> {
  let cdp = sessions.get(page);
  if (!cdp) {
    cdp = await page.context().newCDPSession(page);
    sessions.set(page, cdp);
  }
  return cdp;
}
type Kind = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";

/** All fingers that are down after this event. */
export async function touch(page: Page, type: Kind, points: At[]): Promise<void> {
  const cdp = await session(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id, radiusX: 8, radiusY: 8 })),
  });
}
/** The place in the middle of something, or at a part of it. */
export async function on(what: Locator, u = 0.5, v = 0.5): Promise<At> {
  const box = await what.boundingBox();
  if (!box) throw new Error("not on the screen");
  return { x: box.x + box.width * u, y: box.y + box.height * v };
}
const between = (a: At, b: At, t: number): At => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Fingers that go down together, move together and lift together. */
export async function glide(
  page: Page,
  paths: readonly (readonly [At, At])[],
  { steps = 8, lift = true }: { steps?: number; lift?: boolean } = {},
): Promise<void> {
  await touch(
    page,
    "touchStart",
    paths.map(([from]) => from),
  );
  for (let i = 1; i <= steps; i++) {
    await touch(
      page,
      "touchMove",
      paths.map(([from, to]) => between(from, to, i / steps)),
    );
    await page.waitForTimeout(16);
  }
  if (lift) await touch(page, "touchEnd", []);
}
export const drag = (page: Page, from: At, to: At, more?: { steps?: number; lift?: boolean }) =>
  glide(page, [[from, to]], more);

export async function tap(page: Page, ...at: At[]): Promise<void> {
  await touch(page, "touchStart", at);
  await touch(page, "touchEnd", []);
}
/**
 * A double tap as a hand does it: 40 ms down, `pause` seconds between. The four events go out at once with
 * their own times. Waiting for each answer would make the pause as long as the app is busy, which
 * can be more than the 320 ms that still count as one double tap.
 */
export async function tapTwice(page: Page, at: At, pause = 0.1): Promise<void> {
  const cdp = await session(page);
  const began = Date.now() / 1000 - 0.1 - pause;
  const touchPoints = [{ x: at.x, y: at.y, id: 0, radiusX: 8, radiusY: 8 }];
  await Promise.all(
    [0, 0.04, 0.04 + pause, 0.08 + pause].map((after, i) =>
      cdp.send("Input.dispatchTouchEvent", {
        type: i % 2 ? "touchEnd" : "touchStart",
        touchPoints: i % 2 ? [] : touchPoints,
        timestamp: began + after,
      }),
    ),
  );
}
export async function press(page: Page, at: At, time = 650): Promise<void> {
  await touch(page, "touchStart", [at]);
  await page.waitForTimeout(time);
  await touch(page, "touchEnd", []);
}
/** Two fingers around `at`, `k` times as far apart in the end, their middle moved by `by`. */
export async function pinch(page: Page, at: At, k: number, by: At = { x: 0, y: 0 }): Promise<void> {
  const [near, far] = k > 1 ? [40, 40 * k] : [40 / k, 40];
  const to = { x: at.x + by.x, y: at.y + by.y };
  await glide(page, [
    [
      { x: at.x - near, y: at.y },
      { x: to.x - far, y: to.y },
    ],
    [
      { x: at.x + near, y: at.y },
      { x: to.x + far, y: to.y },
    ],
  ]);
}
/** A pen, with how hard it is pressed. */
export async function pen(page: Page, type: "down" | "move" | "up", at: At, force = 0.5) {
  const cdp = await session(page);
  await cdp.send("Input.dispatchMouseEvent", {
    type: type === "down" ? "mousePressed" : type === "up" ? "mouseReleased" : "mouseMoved",
    pointerType: "pen",
    x: at.x,
    y: at.y,
    button: "left",
    buttons: type === "up" ? 0 : 1,
    clickCount: 1,
    force: type === "up" ? 0 : force,
  });
}
