import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { touchState } from "./state.ts";
import { gripAt, type Pinch, type Surface, touchSurface } from "./surface.ts";

// The window of the test runner is not one that jsdom accepts as the `view` of an event.
const page = document.defaultView as unknown as Record<string, typeof MouseEvent>;
for (const name of ["PointerEvent", "MouseEvent"]) {
  const Real = page[name] as typeof MouseEvent;
  page[name] = class extends Real {
    constructor(type: string, { view: _, ...init }: MouseEventInit = {}) {
      super(type, init);
    }
  };
}

/** What reaches the canvas, what the view is told, and which steps are taken. */
let root: HTMLElement;
let item: HTMLElement;
let got: string[];
let views: Pinch[];
let steps: string[];
let off: () => void;
let more: Partial<Surface>;
let stamp: number | null = null;

const put = (el: Element, x: number, y: number, w: number, h: number) => {
  el.getBoundingClientRect = () => new DOMRect(x, y, w, h);
};
type Kind = "pointerdown" | "pointermove" | "pointerup" | "pointercancel";
function finger(
  type: Kind,
  id: number,
  x: number,
  y: number,
  init: PointerEventInit = {},
  target: Element = item,
): PointerEvent {
  const e = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: id,
    pointerType: "touch",
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    ...init,
  });
  // jsdom stamps events with the real clock, which the pretended one does not move.
  if (stamp !== null) Object.defineProperty(e, "timeStamp", { value: stamp });
  target.dispatchEvent(e);
  return e;
}
const tap = (x: number, y: number, id = 1) => {
  finger("pointerdown", id, x, y);
  finger("pointerup", id, x, y);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  // Later than anything in the test before it.
  vi.advanceTimersByTime(5000);
  document.body.innerHTML = "<div id=root><div id=item></div><i class=grip></i></div>";
  root = document.getElementById("root")!;
  item = document.getElementById("item")!;
  put(root.querySelector(".grip")!, 296, 296, 8, 8);
  stamp = null;
  got = [];
  views = [];
  steps = [];
  more = {};
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "click",
    "dblclick",
  ])
    root.addEventListener(type, (e) =>
      got.push(
        `${type}${(e as MouseEvent).shiftKey ? "+shift" : ""}${e.target === item ? "" : "@grip"}`,
      ),
    );
  off = touchSurface(() => ({
    view: { move: (to) => views.push(to), end: () => steps.push("end") },
    undo: () => steps.push("undo"),
    redo: () => steps.push("redo"),
    ...more,
  })).attach(root);
  touchState.setState({ adding: false, pen: false });
});
afterEach(() => {
  off();
  vi.useRealTimers();
});

describe("one finger", () => {
  it("is a click when it only wobbles, and tells the canvas of no movement", () => {
    finger("pointerdown", 1, 50, 50);
    finger("pointermove", 1, 55, 54);
    expect(got).toEqual([]);
    finger("pointerup", 1, 55, 54);
    expect(got).toEqual(["pointerdown", "pointerup", "click"]);
  });

  it("drags once it left the dead zone, from where it went down", () => {
    const xs: number[] = [];
    root.addEventListener("pointerdown", (e) => xs.push(e.clientX));
    finger("pointerdown", 1, 50, 50);
    finger("pointermove", 1, 70, 50);
    finger("pointermove", 1, 90, 50);
    finger("pointerup", 1, 90, 50);
    expect(got).toEqual(["pointerdown", "pointermove", "pointermove", "pointerup"]);
    expect(xs).toEqual([50]);
  });

  it("hands a system's interruption on, so that the drag is given up", () => {
    finger("pointerdown", 1, 50, 50);
    finger("pointermove", 1, 90, 50);
    finger("pointercancel", 1, 90, 50);
    expect(got.at(-1)).toBe("pointercancel");
    // And before it became a drag, nothing has happened at all.
    got = [];
    finger("pointerdown", 1, 50, 50);
    finger("pointercancel", 1, 50, 50);
    expect(got).toEqual([]);
  });

  it("opens the menu of the right button when it is held, and is no click then", () => {
    const menu = vi.fn((e: Event) => e.preventDefault());
    root.addEventListener("contextmenu", menu);
    finger("pointerdown", 1, 50, 50);
    vi.advanceTimersByTime(600);
    expect(menu).toHaveBeenCalledOnce();
    finger("pointerup", 1, 50, 50);
    expect(got).toEqual([]);
  });

  it("is a double click when it taps twice", () => {
    tap(50, 50);
    vi.advanceTimersByTime(100);
    tap(52, 50);
    expect(got.filter((t) => t === "dblclick")).toHaveLength(1);
  });

  it("takes two taps far apart as two single ones", () => {
    stamp = 10_000;
    tap(50, 50);
    stamp = 10_400;
    tap(52, 50);
    expect(got.filter((t) => t === "click")).toHaveLength(2);
    expect(got).not.toContain("dblclick");
  });

  it("adds to the selection while more are being picked", () => {
    touchState.setState({ adding: true });
    tap(50, 50);
    expect(got).toEqual(["pointerdown+shift", "pointerup+shift", "click+shift"]);
  });

  it("takes a handle it only nearly hits, but a tap there stays a tap on the thing", () => {
    more = { grips: ".grip" };
    finger("pointerdown", 1, 285, 290);
    finger("pointermove", 1, 260, 290);
    finger("pointerup", 1, 260, 290);
    expect(got[0]).toBe("pointerdown@grip");
    got = [];
    tap(285, 290);
    expect(got[0]).toBe("pointerdown");
  });
});

it("goes on dragging when the handle leaves the screen, with the finger over a frame", () => {
  const frame = document.createElement("iframe");
  root.append(frame);
  const inner = frame.contentDocument!;
  const Real = (frame.contentWindow as unknown as Record<string, typeof MouseEvent>).PointerEvent!;
  const thing = inner.body.appendChild(inner.createElement("p"));
  put(frame, 0, 0, 400, 400);
  const surface = touchSurface(() => ({ grips: ".grip", view: { move() {} } }));
  const offs = [surface.attach(root), surface.attach(inner)];
  const heard: string[] = [];
  const grip = root.querySelector(".grip")!;
  // The canvas listens above the handles, as Canvas.tsx does.
  for (const type of ["pointerdown", "pointermove", "pointerup"]) {
    root.addEventListener(type, (e) => {
      heard.push(`${type} ${(e as PointerEvent).screenX}`);
      if (type === "pointermove") grip.remove();
    });
  }
  const at = (type: Kind, x: number) =>
    thing.dispatchEvent(
      new Real(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: "touch",
        clientX: x,
        clientY: 290,
        screenX: x,
        screenY: 290,
      } as PointerEventInit),
    );
  at("pointerdown", 285);
  for (const x of [300, 320, 340]) at("pointermove", x);
  at("pointerup", 340);
  expect(heard).toEqual([
    "pointerdown 285",
    "pointermove 300",
    "pointermove 320",
    "pointermove 340",
    "pointerup 340",
  ]);
  for (const o of offs) o();
});

describe("more fingers", () => {
  it("move and zoom the view, and the canvas hears nothing of them", () => {
    finger("pointerdown", 1, 100, 100);
    finger("pointerdown", 2, 200, 100);
    finger("pointermove", 1, 80, 100);
    finger("pointermove", 2, 220, 100);
    finger("pointermove", 2, 360, 100);
    const last = views.at(-1)!;
    expect(last.k).toBeCloseTo(280 / 120, 1);
    expect(last.at).toEqual({ x: 220, y: 100 });
    finger("pointerup", 2, 360, 100);
    // The finger that stays does not begin to drag.
    finger("pointermove", 1, 10, 10);
    finger("pointerup", 1, 10, 10);
    expect(got).toEqual([]);
    expect(steps).toEqual(["end"]);
  });

  it("take back a drag that began a moment before", () => {
    finger("pointerdown", 1, 100, 100);
    finger("pointermove", 1, 120, 100);
    finger("pointerdown", 2, 200, 100);
    expect(got.at(-1)).toBe("pointercancel");
  });

  it("do not disturb a drag that is under way", () => {
    finger("pointerdown", 1, 100, 100);
    finger("pointermove", 1, 120, 100);
    const late = new PointerEvent("pointerdown", {
      bubbles: true,
      pointerId: 2,
      pointerType: "touch",
      clientX: 200,
      clientY: 100,
    });
    Object.defineProperty(late, "timeStamp", { value: late.timeStamp + 900 });
    item.dispatchEvent(late);
    finger("pointerup", 2, 200, 100);
    finger("pointermove", 1, 140, 100);
    finger("pointerup", 1, 140, 100);
    expect(got).toEqual(["pointerdown", "pointermove", "pointermove", "pointerup"]);
    expect(steps).toEqual([]);
  });

  it("take a step back with two and bring it again with three", () => {
    finger("pointerdown", 1, 100, 100);
    finger("pointerdown", 2, 200, 100);
    finger("pointerup", 1, 100, 100);
    finger("pointerup", 2, 200, 100);
    for (const id of [1, 2, 3]) finger("pointerdown", id, 60 * id, 100);
    for (const id of [1, 2, 3]) finger("pointerup", id, 60 * id, 100);
    expect(steps).toEqual(["undo", "redo"]);
    expect(got).toEqual([]);
  });
});

describe("a pen", () => {
  const nib = { pointerType: "pen", pressure: 0.7 };
  it("goes straight to the canvas, and the hand under it is ignored", () => {
    const hard: number[] = [];
    root.addEventListener("pointermove", (e) => hard.push(e.pressure));
    finger("pointerdown", 9, 50, 50, nib);
    finger("pointerdown", 1, 200, 300, { width: 40, height: 40 });
    finger("pointermove", 1, 240, 300);
    finger("pointermove", 9, 60, 50, nib);
    finger("pointerup", 1, 240, 300);
    finger("pointerup", 9, 60, 50, nib);
    expect(got).toEqual(["pointerdown", "pointermove", "pointerup"]);
    expect(hard).toEqual([expect.closeTo(0.7)]);
    expect(steps).toEqual([]);
  });

  it("leaves moving the view to one finger while a drawing tool is in hand", () => {
    more = { draws: () => true };
    finger("pointerdown", 9, 50, 50, nib);
    finger("pointerup", 9, 50, 50, nib);
    vi.advanceTimersByTime(1000);
    got = [];
    finger("pointerdown", 1, 100, 100);
    finger("pointermove", 1, 130, 100);
    finger("pointermove", 1, 160, 120);
    finger("pointerup", 1, 160, 120);
    expect(got).toEqual([]);
    expect(views.at(-1)?.at).toEqual({ x: 160, y: 120 });
  });

  it("is not needed: without one, a finger draws", () => {
    more = { draws: () => true };
    finger("pointerdown", 1, 100, 100);
    finger("pointermove", 1, 105, 100);
    expect(got).toEqual(["pointerdown", "pointermove"]);
  });
});

it("a mouse passes as if nothing were there", () => {
  const mouse = { pointerType: "mouse" };
  finger("pointerdown", 1, 50, 50, mouse);
  finger("pointermove", 1, 51, 50, mouse);
  finger("pointerup", 1, 51, 50, mouse);
  expect(got).toEqual(["pointerdown", "pointermove", "pointerup"]);
});

it("fields and buttons on a canvas stay with the browser", () => {
  root.insertAdjacentHTML("beforeend", "<button></button>");
  const button = root.querySelector("button")!;
  const e = finger("pointerdown", 1, 5, 5, {}, button);
  expect(e.defaultPrevented).toBe(false);
  expect(got).toEqual(["pointerdown@grip"]);
});

it("a mark in the middle of something lets a finger through, but not a mouse", () => {
  const mark = document.createElement("b");
  root.append(mark);
  more = { through: "b" };
  document.elementsFromPoint = () => [mark, item, root];
  const hit: EventTarget[] = [];
  root.addEventListener("pointerdown", (e) => hit.push(e.target!));
  finger("pointerdown", 1, 100, 100, {}, mark);
  finger("pointermove", 1, 140, 100, {}, mark);
  finger("pointerup", 1, 140, 100, {}, mark);
  expect(hit).toEqual([item]);
  finger("pointerdown", 2, 100, 100, { pointerType: "mouse" }, mark);
  expect(hit).toEqual([item, mark]);
});

it("inside a small selection the handles reach less far, so that it can still be moved", () => {
  document.body.innerHTML = '<div id="r">' + "<i></i>".repeat(4) + "</div>";
  const r = document.getElementById("r")!;
  const at = (n: number, x: number, y: number) => put(r.children[n]!, x - 4, y - 4, 8, 8);
  at(0, 100, 100);
  at(1, 140, 100);
  at(2, 100, 140);
  at(3, 140, 140);
  expect(gripAt(r, "i", { x: 120, y: 120 })).toBeNull();
  expect(gripAt(r, "i", { x: 84, y: 90 })).toBe(r.children[0]);
  expect(gripAt(r, "i", { x: 60, y: 90 })).toBeNull();
  // The two ends of a bar.
  document.body.innerHTML = '<div id="r"><i></i><i></i></div>';
  const bar = document.getElementById("r")!;
  put(bar.children[0]!, 100, 100, 6, 30);
  put(bar.children[1]!, 134, 100, 6, 30);
  expect(gripAt(bar, "i", { x: 120, y: 115 })).toBeNull();
  expect(gripAt(bar, "i", { x: 88, y: 115 })).toBe(bar.children[0]);
});
