import { audioClips, frameCount } from "@rune/motion";
import type { AudioPlayer, Renderer } from "@rune/render";
import { type RefObject, useEffect, useRef, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { renderAssets } from "./assets.ts";
import { useSession } from "./context.tsx";
import { type Engine, loadEngine } from "./engine.ts";
import { proxyOf, useProxies } from "./film/proxies.ts";
import { frameDrawn } from "./film/scope-feed.ts";
import { stageLoaded } from "./mesh/stage-link.ts";
import { adapt, LEVELS, playTime, previewScale, startPace } from "./playback.ts";
import { sceneGuides } from "./scene/guides.ts";
import { viewedDoc } from "./scene/orbit.ts";
import { sharpen, showsScene } from "./sharpen.ts";

export interface Stage {
  engine: Engine | null;
  /** CSS family of each `dna.font` key, for measuring text. */
  families: ReadonlyMap<string, string>;
  problem: string | null;
  renderer: Renderer | null;
}

/** Milliseconds one picture of the preview may spend on smoke that lies far ahead. */
const PATIENCE = 40;

/** Keys of `dna.font` used by a composition and those inside it, with the text each draws. */
function fontsUsed(session: ReturnType<typeof useSession>) {
  const doc = session.view.getState().draft ?? session.editor.getState().doc;
  const out = new Map<string, { weight: number; italic: boolean; text: string }>();
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const layer of Object.values(doc.compositions?.[id]?.layers ?? {})) {
      if (layer.type === "comp") visit(layer.props.compId);
      if (layer.type !== "text" && layer.type !== "captions") continue;
      const key = layer.props.font.token.slice("font.".length);
      const old = out.get(key);
      out.set(key, {
        weight: layer.props.weight,
        italic: layer.props.italic ?? false,
        text:
          (old?.text ?? "") +
          (layer.type === "text"
            ? layer.props.text
            : layer.props.cues.map((c) => c.text).join("\n")),
      });
    }
  };
  visit(session.view.getState().compositionId);
  return out;
}

/**
 * Owns the renderer of the stage: draws when something changed, runs the playback clock and keeps
 * the preview at a resolution this device can hold.
 */
export function useRenderer(
  canvas: RefObject<HTMLCanvasElement | null>,
  screenScale: () => number,
): Stage {
  const session = useSession();
  const [engine, setEngine] = useState<Engine | null>(null);
  const [families, setFamilies] = useState<ReadonlyMap<string, string>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const screen = useRef(screenScale);
  screen.current = screenScale;
  const [shownBy, setShownBy] = useState<Renderer | null>(null);
  /** Fonts and models have arrived: the overlay asks for the boxes of objects again. */
  const [, setLoads] = useState(0);
  const redraw = useRef(() => {});

  useEffect(() => {
    const { editor, view } = session;
    // A drag or an open colour picker shows a draft; what it needs is loaded for it too.
    const latest = () => view.getState().draft ?? editor.getState().doc;
    const assets = renderAssets(latest);
    let renderer: Renderer | null = null;
    let gone = false;
    let frame = 0;
    let shown: unknown = null;
    let pace = startPace();
    let clock: { from: number; at: number; drawn: number; last: number } | null = null;
    let preparedFor: unknown = null;
    let loaded: Engine | null = null;
    let player: AudioPlayer | null = null;
    /** The sound's own clock leads while there is something to hear. */
    let sounding = false;

    /** Called within the click or key press that starts playing, or the browser keeps sound off. */
    const startSound = () => {
      const state = view.getState();
      const doc = latest();
      const comp = doc.compositions?.[state.compositionId];
      sounding = Boolean(loaded && comp && audioClips(doc, comp).length);
      if (!sounding || !loaded || !comp) return;
      const range = state.work ?? [0, comp.duration];
      const work: [number, number] = [range[0], Math.min(range[1], comp.duration)];
      const { time } = playTime(state.time, 0, work, state.loop, comp.fps);
      const silent = (error: unknown) => {
        sounding = false;
        // The picture goes on by its own clock, from where it stands.
        clock = null;
        reportError(error, "sound");
        if (!gone) view.getState().set({ notice: "The sound could not be played" });
      };
      try {
        player ??= loaded.createAudioPlayer({ assets });
        player.setDocument(doc);
        const loop = state.loop ? { loop: { start: work[0], end: work[1] } } : {};
        const mine = player;
        void mine.play(comp.id, time, loop).then(() => {
          const { missing } = view.getState();
          const more = mine.missing.filter((name) => !missing.includes(name));
          if (more.length && !gone) view.getState().set({ missing: [...missing, ...more] });
        }, silent);
      } catch (error) {
        silent(error);
      }
    };

    let rest: () => void = () => {};
    const draw = (sceneSamples?: number) => {
      if (!renderer) return;
      const state = view.getState();
      const doc = viewedDoc(latest(), state);
      const comp = doc.compositions?.[state.compositionId];
      if (!comp) return;
      if (doc !== shown) {
        renderer.setDocument(doc);
        shown = doc;
      }
      const guides = canvas.current && sceneGuides(canvas.current, latest(), state);
      const level = LEVELS[state.playing ? pace.level : 0] as (typeof LEVELS)[number];
      try {
        renderer.render(comp.id, state.time, {
          transparent: state.grid,
          patience: PATIENCE,
          ...(sceneSamples && { sceneSamples }),
          ...(guides && { guides }),
          scale: previewScale(
            state.quality,
            level,
            screen.current(),
            comp,
            renderer.limits.maxSize,
          ),
          ...(state.playing &&
            state.quality === "auto" && {
              samples: Math.min(level.samples, comp.motionBlur.samples),
            }),
        });
        if (canvas.current) frameDrawn(canvas.current, schedule);
      } catch (error) {
        setProblem(reportError(error, "preview").message);
        view.getState().play(false);
      }
    };

    /**
     * Loads what the document needs, then draws again with it: text whose font was never prepared
     * is not drawn. One at a time, so that an older answer never lands after a newer one.
     */
    let preparing = false;
    const prepare = async () => {
      if (!renderer || preparing) return;
      preparing = true;
      try {
        while (!gone && preparedFor !== latest()) {
          const doc = latest();
          preparedFor = doc;
          renderer.setDocument(doc);
          shown = doc;
          const { missing } = await renderer.prepare(view.getState().compositionId);
          const next = new Map<string, string>();
          for (const [key, face] of fontsUsed(session)) {
            next.set(key, (await assets.font(key, face)).family);
          }
          if (gone) return;
          setFamilies((old) =>
            old.size === next.size && [...next].every(([k, v]) => old.get(k) === v) ? old : next,
          );
          if (missing.join("\n") !== view.getState().missing.join("\n"))
            view.getState().set({ missing });
          setLoads((n) => n + 1);
          stageLoaded(session);
          schedule();
        }
      } catch (error) {
        if (!gone) setProblem(reportError(error, "preview").message);
      } finally {
        preparing = false;
      }
    };

    const tick = (now: number) => {
      frame = 0;
      const state = view.getState();
      if (!state.playing) {
        clock = null;
        rest();
        draw();
        if (renderer?.behind) schedule();
        // Nobody waits for a better picture while a hand is still moving something.
        if (
          loaded &&
          canvas.current &&
          !renderer?.behind &&
          state.draft === null &&
          showsScene(latest(), state.compositionId)
        ) {
          rest = sharpen(canvas.current, draw, loaded.SCENE_SAMPLES);
        }
        return;
      }
      rest();
      const comp = session.comp();
      if (!comp) return;
      if (!clock) clock = { from: state.time, at: now, drawn: -1, last: now };
      const range = state.work ?? [0, comp.duration];
      const end = Math.min(range[1], comp.duration);
      const heard = sounding && player?.playing ? player.time : null;
      if (sounding && heard === null) {
        // The sound reached the end of the composition before this frame did.
        state.setTime(end - 1 / comp.fps);
        state.play(false);
        return;
      }
      const { time, done } =
        heard === null
          ? playTime(clock.from, (now - clock.at) / 1000, [range[0], end], state.loop, comp.fps)
          : {
              time: Math.min(end - 1 / comp.fps, Math.floor(heard * comp.fps + 1e-4) / comp.fps),
              done: !state.loop && heard >= end,
            };
      const index = Math.min(frameCount(comp) - 1, Math.round(time * comp.fps));
      if (index !== clock.drawn) {
        // How long the last frame took to come round, against what a frame may take.
        if (clock.drawn >= 0) {
          pace = adapt(pace, now - clock.last, 1000 / Math.min(comp.fps, 60));
        }
        clock.drawn = index;
        clock.last = now;
        state.setTime(time);
        draw();
      }
      if (done) state.play(false);
      schedule();
    };

    const schedule = () => {
      if (!frame && !gone) frame = requestAnimationFrame(tick);
    };
    redraw.current = schedule;

    const offView = view.subscribe((s, old) => {
      if (s.draft !== old.draft) {
        void prepare();
        if (s.playing) player?.setDocument(latest());
      }
      if (s.playing !== old.playing) {
        clock = null;
        if (s.playing) startSound();
        else player?.pause();
        schedule();
      } else if (
        s.draft !== old.draft ||
        s.quality !== old.quality ||
        s.grid !== old.grid ||
        s.zoom !== old.zoom ||
        s.orbit !== old.orbit ||
        s.stage !== old.stage ||
        s.floor !== old.floor ||
        s.objects !== old.objects ||
        s.layers !== old.layers ||
        s.meshEdit !== old.meshEdit ||
        (!s.playing && s.time !== old.time)
      ) {
        schedule();
      }
    });
    const usable = (s: ReturnType<typeof useProxies.getState>) =>
      s.shown ? [...s.of].flatMap(([sha, p]) => (p.is === "ready" ? [sha] : [])).join() : "";
    const offProxies = useProxies.subscribe((s, old) => {
      if (!renderer || usable(s) === usable(old)) return;
      renderer.reopenFootage();
      preparedFor = null;
      void prepare();
    });
    const offEditor = editor.subscribe((s, old) => {
      if (s.doc === old.doc) return;
      if (view.getState().playing) player?.setDocument(s.doc);
      schedule();
      void prepare();
    });

    void loadEngine()
      .then((engine) => {
        if (gone || !canvas.current) return;
        loaded = engine;
        renderer = engine.createRenderer({
          canvas: canvas.current,
          assets: { ...assets, proxy: (id) => proxyOf(latest(), id) },
        });
        renderer.onFootage = () => {
          if (!view.getState().playing) schedule();
        };
        renderer.onRestored = () => {
          shown = null;
          preparedFor = null;
          void prepare();
          schedule();
        };
        setEngine(engine);
        setShownBy(renderer);
        schedule();
        return prepare();
      })
      .catch((error) => {
        if (!gone) setProblem(reportError(error, "composition engine").message);
      });

    return () => {
      gone = true;
      rest();
      offView();
      offEditor();
      offProxies();
      cancelAnimationFrame(frame);
      view.getState().play(false);
      player?.dispose();
      renderer?.dispose();
    };
  }, [session, canvas]);

  // The window or zoom changed the size on screen.
  const size = screenScale();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `size` is the reason to draw again
  useEffect(() => redraw.current(), [size]);

  return { engine, families, problem, renderer: shownBy };
}
