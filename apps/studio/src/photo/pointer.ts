/** What the pointer does on the picture, tool by tool. */
import {
  type Combine,
  cornersOf,
  hexToRgb,
  type Point,
  type Rect,
  type Sample,
} from "@rune/raster/settings";
import type { PhotoClient } from "./client.ts";
import { gestureKey, type Session } from "./session.ts";
import { paletteColour } from "./space.ts";
import { isBrushTool, toolInfo } from "./tools.ts";

export interface Press {
  /** In the picture. */
  at: Point;
  /** On the screen, from the stage's corner. */
  on: Point;
  samples: Sample[];
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
}
interface Drag {
  move(p: Press): void;
  end(p: Press): void;
  cancel(): void;
}

const HOW: Record<string, Combine> = { "10": "add", "01": "subtract", "11": "intersect" };
const rectOf = (a: Point, b: Point, square: boolean, middle: boolean): Rect => {
  let w = b.x - a.x;
  let h = b.y - a.y;
  if (square) {
    const s = Math.max(Math.abs(w), Math.abs(h));
    w = w < 0 ? -s : s;
    h = h < 0 ? -s : s;
  }
  const from = middle ? { x: a.x - w, y: a.y - h } : a;
  if (middle) {
    w *= 2;
    h *= 2;
  }
  const x = Math.round(Math.min(from.x, from.x + w));
  const y = Math.round(Math.min(from.y, from.y + h));
  return {
    x,
    y,
    width: Math.round(Math.max(from.x, from.x + w)) - x,
    height: Math.round(Math.max(from.y, from.y + h)) - y,
  };
};
const snapped = (a: Point, b: Point): Point => {
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / step) * step;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  return { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length };
};

export class Pointer {
  private readonly session: Session;
  private drag: Drag | null = null;
  /** Points of a lasso that goes from click to click. */
  private anchors: { points: Point[]; how: Combine } | null = null;
  private tracing: { from: Point; path: Point[] } | null = null;
  private lastDab: Point | null = null;
  private offset: Point | null = null;

  constructor(session: Session) {
    this.session = session;
  }
  private get client(): PhotoClient {
    return this.session.client;
  }
  private get now() {
    return this.session.view.getState();
  }
  private draft(draft: ReturnType<Session["view"]["getState"]>["draft"]) {
    this.session.view.setState({ draft });
  }

  down(p: Press, pan: boolean): void {
    if (this.drag || this.now.lost || !this.now.photo) return;
    this.drag = this.begin(p, pan);
  }
  move(p: Press): void {
    if (this.drag) this.drag.move(p);
    else if (this.anchors) this.hover(p);
  }
  up(p: Press): void {
    const drag = this.drag;
    this.drag = null;
    drag?.end(p);
  }
  /** Tells whether there was anything to stop. */
  cancel(): boolean {
    const had = Boolean(this.drag || this.anchors);
    this.drag?.cancel();
    this.drag = null;
    this.anchors = null;
    this.tracing = null;
    this.draft(null);
    return had;
  }
  /** Enter closes a lasso, Backspace takes its last corner back. */
  key(key: string): boolean {
    if (!this.anchors) return false;
    if (key === "Enter") this.close();
    else if (key === "Backspace") {
      if (this.anchors.points.length > 1) this.anchors.points.pop();
      this.draft({ kind: "path", points: [...this.anchors.points] });
    } else return false;
    return true;
  }

  private begin(p: Press, pan: boolean): Drag | null {
    const { tool, view, options, brushes, front, photo } = this.now;
    const { client, session } = this;
    if (pan || tool === "hand") {
      return {
        move: (q) =>
          session.setView({ ...view, x: view.x + q.on.x - p.on.x, y: view.y + q.on.y - p.on.y }),
        end: () => {},
        cancel: () => session.setView(view),
      };
    }
    const how = HOW[`${+p.shift}${+p.alt}`] ?? options.how;
    const select = { how, feather: options.feather };
    const looks = {
      tolerance: options.tolerance,
      contiguous: options.contiguous,
      all: options.all,
    };
    const nothing = { move: () => {}, end: () => {}, cancel: () => {} };
    switch (tool) {
      case "zoom":
        session.zoomTo(p.alt ? view.zoom / 1.5 : view.zoom * 1.5, p.on);
        return nothing;
      case "picker":
        return this.pick(p);
      case "rectangle":
      case "ellipse": {
        // Shift and Alt held from the start add and take away; pressed later they shape.
        let fresh = !p.shift && !p.alt;
        const rect = (q: Press) => {
          if (!q.shift && !q.alt) fresh = true;
          return rectOf(p.at, q.at, fresh && q.shift, fresh && q.alt);
        };
        return {
          move: (q) => this.draft({ kind: tool, rect: rect(q) }),
          end: (q) => {
            const r = rect(q);
            this.draft(null);
            if (r.width < 1 || r.height < 1) {
              if (how === "replace") client.send("selectNone");
            } else client.send("selectShape", tool, r, select);
          },
          cancel: () => this.draft(null),
        };
      }
      case "lasso": {
        const points = [p.at];
        return {
          move: (q) => {
            points.push(...q.samples);
            this.draft({ kind: "path", points: [...points] });
          },
          end: () => {
            this.draft(null);
            if (points.length > 2) client.send("selectPath", points, select);
            else if (how === "replace") client.send("selectNone");
          },
          cancel: () => this.draft(null),
        };
      }
      case "polygon":
      case "magnetic":
        this.corner(p, how);
        return nothing;
      case "wand":
        client.send("wand", p.at, { ...select, ...looks });
        return nothing;
      case "range":
        void this.range(p, how);
        return nothing;
      case "bucket":
        client.send("bucket", p.at, front, {
          ...looks,
          opacity: options.opacity,
          lockAlpha: options.lockAlpha,
        });
        return nothing;
      case "redeye":
        client.send("redEye", p.at, options.redSize / 2, options.darken);
        return nothing;
      case "gradient": {
        const to = (q: Press) => (q.shift ? snapped(p.at, q.at) : q.at);
        return {
          move: (q) => this.draft({ kind: "line", from: p.at, to: to(q) }),
          end: (q) => {
            this.draft(null);
            const end = to(q);
            if (Math.hypot(end.x - p.at.x, end.y - p.at.y) < 1) return;
            client.send("gradient", options.shape, p.at, end, this.stops(), {
              opacity: options.opacity,
              lockAlpha: options.lockAlpha,
            });
          },
          cancel: () => this.draft(null),
        };
      }
      case "text":
        this.session.write(p.at);
        return nothing;
      case "move":
        return this.moving(p);
      default:
        if (!isBrushTool(tool) || !photo) return null;
        return this.stroke(p, tool, brushes[tool]);
    }
  }

  private stops() {
    const { options, front, back } = this.now;
    if (options.gradient === "own") return options.stops;
    return [
      { at: 0, color: front, alpha: 1 },
      options.gradient === "two"
        ? { at: 1, color: back, alpha: 1 }
        : { at: 1, color: front, alpha: 0 },
    ];
  }

  private pick(p: Press): Drag {
    const read = (q: Press) =>
      void this.client
        .call("colourAt", q.at.x, q.at.y)
        .then(([r = 0, g = 0, b = 0, a = 0]) => {
          if (!a) return;
          const hex = paletteColour(this.now.photo?.space ?? "srgb", [r, g, b]);
          this.session.view.setState(p.alt ? { back: hex } : { front: hex });
        })
        .catch(() => {});
    read(p);
    return { move: read, end: () => {}, cancel: () => {} };
  }

  private async range(p: Press, how: Combine): Promise<void> {
    const { options, picked } = this.now;
    const [r = 0, g = 0, b = 0] = await this.client.call("colourAt", p.at.x, p.at.y);
    // More picks widen the range; the selection is made anew from all of them.
    const colours: [number, number, number][] = [...(p.shift ? picked : []), [r, g, b]];
    this.session.view.setState({ picked: colours });
    this.client.send("selectColours", colours, options.tolerance, {
      how: p.shift ? "replace" : how,
      feather: options.feather,
      all: options.all,
    });
  }

  private moving(p: Press): Drag {
    const { client } = this;
    let box: Rect | null = null;
    let over = false;
    let by = { x: 0, y: 0 };
    const place = () => {
      if (!box) return;
      const points = cornersOf({ ...box, x: box.x + by.x, y: box.y + by.y });
      client.live("place", "place", { kind: "corners", from: box, points });
    };
    void this.session.attempt(
      client.call("placeStart", "Move").then((r) => {
        box = r;
        if (over) finish();
        else place();
      }),
    );
    const finish = () => {
      if (!box) return;
      place();
      void client.rest().then(() => client.send("placeEnd", by.x !== 0 || by.y !== 0));
    };
    const moved = (q: Press) => {
      by = { x: Math.round(q.at.x - p.at.x), y: Math.round(q.at.y - p.at.y) };
      if (q.shift) by = Math.abs(by.x) > Math.abs(by.y) ? { x: by.x, y: 0 } : { x: 0, y: by.y };
    };
    return {
      move: (q) => {
        moved(q);
        place();
      },
      end: (q) => {
        moved(q);
        over = true;
        finish();
      },
      cancel: () => {
        by = { x: 0, y: 0 };
        over = true;
        finish();
      },
    };
  }

  private stroke(
    p: Press,
    tool: Parameters<typeof toolInfo>[0],
    brush: ReturnType<Session["view"]["getState"]>["brushes"]["brush"],
  ): Drag | null {
    const { client, session } = this;
    const { options, front, source } = this.now;
    const picks = tool === "clone" || tool === "heal";
    if (picks && (p.alt || !source)) {
      if (!p.alt) {
        void session.attempt(Promise.reject(new Error("Alt-click the place to copy from first.")));
        return null;
      }
      session.view.setState({ source: p.at });
      this.offset = null;
      return null;
    }
    if (picks && source && (!this.offset || !options.aligned)) {
      this.offset = { x: Math.round(source.x - p.at.x), y: Math.round(source.y - p.at.y) };
    }
    const { x: dx, y: dy } = this.offset ?? { x: 0, y: 0 };
    const how =
      tool === "eraser"
        ? ({ kind: "erase" } as const)
        : tool === "dodge" || tool === "burn"
          ? ({ kind: tool, range: options.range, exposure: options.exposure } as const)
          : tool === "smudge"
            ? ({ kind: "smudge", strength: options.strength } as const)
            : tool === "clone" || tool === "heal"
              ? ({ kind: tool, dx, dy } as const)
              : tool === "spot"
                ? ({ kind: "spot" } as const)
                : ({ kind: "paint", color: hexToRgb(front) } as const);
    let broken = false;
    client
      .call("strokeStart", brush, how, {
        label: toolInfo(tool).label,
        all: options.all,
        lockAlpha: options.lockAlpha,
        seed: Math.floor(Math.random() * 2 ** 30),
      })
      .catch((e: Error) => {
        broken = true;
        void session.attempt(Promise.reject(e));
      });
    // What arrives while one stretch is being drawn goes along with the next.
    let samples: Sample[] = [];
    let sending: Promise<void> | null = null;
    const push = (more: readonly Sample[]) => {
      samples.push(...more);
      sending ??= (async () => {
        while (samples.length && !broken) {
          const some = samples;
          samples = [];
          await client.call("strokeMove", some).catch(() => {});
        }
        sending = null;
      })();
    };
    // Shift joins this stroke to the end of the last one.
    if (p.shift && this.lastDab) push([{ ...(p.samples[0] as Sample), ...this.lastDab }]);
    push(p.samples);
    // The line is rounded between the last places of the hand and so trails it a little. While the
    // hand rests, its place is told again until the line has caught up.
    let rest: ReturnType<typeof setTimeout> | undefined;
    const resting = (at: Sample | undefined, times: number) => {
      clearTimeout(rest);
      if (!at || !times) return;
      rest = setTimeout(() => {
        push([at]);
        resting(at, times - 1);
      }, 24);
    };
    return {
      move: (q) => {
        push(q.samples);
        resting(q.samples.at(-1), 6);
      },
      end: (q) => {
        clearTimeout(rest);
        this.lastDab = q.at;
        void (async () => {
          while (sending) await sending;
          if (!broken) client.send("strokeEnd");
        })();
      },
      cancel: () => {
        clearTimeout(rest);
        samples = [];
        broken = true;
        client.send("strokeCancel");
      },
    };
  }

  // ── lassos from click to click ─────────────────────────────────────────────
  private corner(p: Press, how: Combine): void {
    const { view, tool } = this.now;
    if (!this.anchors) {
      this.anchors = { points: [p.at], how };
      this.tracing = { from: p.at, path: [] };
      this.draft({ kind: "path", points: [p.at] });
      return;
    }
    const { points } = this.anchors;
    const first = points[0] as Point;
    const near = Math.hypot(first.x - p.at.x, first.y - p.at.y) * view.zoom < 8;
    if (tool === "magnetic" && this.tracing?.path.length) points.push(...this.tracing.path);
    points.push(p.at);
    this.tracing = { from: p.at, path: [] };
    if (near && points.length > 3) this.close();
    else this.draft({ kind: "path", points: [...points] });
  }
  private hover(p: Press): void {
    const { anchors, tracing } = this;
    if (!anchors) return;
    const { tool, view } = this.now;
    if (tool !== "magnetic" || !tracing) {
      this.draft({ kind: "path", points: anchors.points, hot: p.at });
      return;
    }
    if (this.asking) {
      this.wish = p;
      return;
    }
    this.asking = true;
    const level = Math.max(0, Math.round(Math.log2(1 / view.zoom)));
    void this.client
      .call("trace", tracing.from, p.at, level)
      .then((path) => {
        if (this.anchors !== anchors || this.tracing !== tracing) return;
        tracing.path = path;
        this.draft({ kind: "path", points: [...anchors.points, ...path], hot: p.at });
      })
      .catch(() => {})
      .finally(() => {
        this.asking = false;
        const next = this.wish;
        this.wish = null;
        if (next) this.hover(next);
      });
  }
  private asking = false;
  private wish: Press | null = null;
  private close(): void {
    const made = this.anchors;
    this.anchors = null;
    this.tracing = null;
    this.draft(null);
    if (made && made.points.length > 2) {
      this.client.send("selectPath", made.points, {
        how: made.how,
        feather: this.now.options.feather,
      });
    }
  }
}

export const nudgeKey = () => gestureKey("nudge");
