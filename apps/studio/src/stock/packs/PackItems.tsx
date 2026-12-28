/** What installed packs hold for one shelf, with the same tiles and actions as what is built in. */
import type { Asset } from "@rune/document";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { visit } from "../../api/server.ts";
import { asBackground, keep, place } from "../../create/place.ts";
import { useEditorStore } from "../../editor/store-context.tsx";
import { getPlatform } from "../../platform/index.ts";
import { Button } from "../../ui/primitives.tsx";
import { Grid, type ShelfProps } from "../shelves.tsx";
import { type Action, Tile } from "../Tile.tsx";
import { PackError, previewType } from "./archive.ts";
import { type Found, searchItems } from "./library.ts";
import { assetOf } from "./take.ts";
import "./packs.css";

const keyOf = ({ pack, item }: Found) => `${pack.sha256}:${item.id}`;

/** Calls `load` once the element comes near the visible part of the list. */
function useNear(load: () => () => void) {
  const box = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: an item never changes under its key
  useEffect(() => {
    let undo: (() => void) | undefined;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        watch.disconnect();
        undo = load();
      },
      { rootMargin: "300px" },
    );
    if (box.current) watch.observe(box.current);
    return () => {
      watch.disconnect();
      undo?.();
    };
  }, []);
  return box;
}

function Picture({ found: { pack, item } }: { found: Found }) {
  const [url, setUrl] = useState<string>();
  const box = useNear(() => {
    let made: string | undefined;
    let live = true;
    const ref = item.preview;
    if (ref) {
      void pack.read(ref).then(
        (bytes) => {
          if (!live) return;
          made = URL.createObjectURL(new Blob([bytes], { type: previewType(bytes) }));
          setUrl(made);
        },
        () => {},
      );
    }
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  });
  return (
    <span ref={box} className="stock-fill">
      {url ? (
        <img src={url} alt="" className={item.kind === "picture" ? "pack-photo" : ""} />
      ) : null}
    </span>
  );
}

/** A font shown in itself. */
function Specimen({ found }: { found: Found }) {
  const [family, setFamily] = useState<string>();
  const box = useNear(() => {
    let live = true;
    let face: FontFace | undefined;
    const name = `rune-pack-${found.item.file.sha256.slice(0, 16)}`;
    void (async () => {
      const bytes = await found.pack.read(found.item.file);
      if (!live) return;
      face = await new FontFace(name, bytes).load();
      if (!live) return;
      document.fonts.add(face);
      setFamily(name);
    })().catch(() => {});
    return () => {
      live = false;
      if (face) document.fonts.delete(face);
    };
  });
  return (
    <span ref={box} className="pack-type" style={family ? { fontFamily: `"${family}"` } : {}}>
      {family ? "Aa" : null}
    </span>
  );
}

const problem = (error: unknown, name: string) =>
  error instanceof PackError ? error.message : `${name} could not be added.`;

async function showSource(url: string) {
  if (isTauri()) await visit(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

function Sounds({ found, use, say }: { found: Found[]; use: Use; say: (text: string) => void }) {
  const player = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [shown, setShown] = useState(60);
  /** Counts presses, so that a slow file does not start after the next was asked for. */
  const turn = useRef(0);
  const stop = () => {
    turn.current++;
    player.current?.pause();
    if (player.current) URL.revokeObjectURL(player.current.src);
    player.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the list goes away
  useEffect(() => stop, []);
  const play = async (one: Found) => {
    const key = keyOf(one);
    stop();
    if (playing === key) return setPlaying(null);
    setPlaying(key);
    const mine = turn.current;
    try {
      const bytes = await one.pack.read(one.item.file);
      if (mine !== turn.current) return;
      const audio = new Audio(URL.createObjectURL(new Blob([bytes])));
      audio.addEventListener("ended", () => {
        stop();
        setPlaying(null);
      });
      player.current = audio;
      await audio.play();
    } catch {
      if (mine !== turn.current) return;
      setPlaying(null);
      say("This sound could not be played.");
    }
  };
  return (
    <>
      <ul className="stock-list">
        {found.slice(0, shown).map((one) => {
          const { name, tags, source } = one.item;
          const on = playing === keyOf(one);
          return (
            <li key={keyOf(one)}>
              <Button aria-label={`${on ? "Stop" : "Play"} ${name}`} onPress={() => void play(one)}>
                {on ? "Stop" : "Play"}
              </Button>
              <span>{name}</span>
              <span className="stock-note">{tags[0]}</span>
              <Button aria-label={`Keep ${name} in Assets`} onPress={() => void use(one, "keep")}>
                Keep
              </Button>
              <Button aria-label={`Source page of ${name}`} onPress={() => void showSource(source)}>
                Source
              </Button>
            </li>
          );
        })}
      </ul>
      {found.length > shown ? (
        <Button onPress={() => setShown(shown + 120)}>Show more ({found.length - shown})</Button>
      ) : null}
    </>
  );
}

type Use = (found: Found, how: "place" | "background" | "keep") => Promise<void>;

export default function PackItems({ items, words, say, onClose }: ShelfProps & { items: Found[] }) {
  const store = useEditorStore();
  const search = useMemo(() => searchItems(items), [items]);
  const query = words.join(" ");
  const found = useMemo(() => search(query), [search, query]);

  const use: Use = async (one, how) => {
    const { name, kind } = one.item;
    say(`Adding ${name}…`);
    try {
      const asset: Asset = await assetOf(one);
      const drawable = asset.kind === "image" || asset.kind === "vector" ? asset : null;
      if (how === "keep" || !drawable) {
        if (keep(store, asset)) say(`${name} is in Assets`);
      } else if (
        how === "place"
          ? place(store, drawable)
          : await asBackground(store, drawable, kind === "texture")
      ) {
        onClose();
      } else say("It could not be placed here.");
    } catch (error) {
      say(problem(error, name));
    }
  };

  const actionsFor = (one: Found): Action[] => {
    const { item, pack } = one;
    const all: Action[] = [];
    if (["picture", "texture", "illustration"].includes(item.kind)) {
      all.push(
        { id: "place", label: "Place", run: () => use(one, "place") },
        { id: "fill", label: "As background", run: () => use(one, "background") },
      );
    }
    all.push({ id: "keep", label: "Keep in Assets", run: () => use(one, "keep") });
    const text = item.licenceText;
    if (text) {
      all.push({
        id: "licence",
        label: "Save licence",
        run: async () => {
          try {
            const bytes = await pack.read(text);
            const file = new Blob([bytes], { type: "text/plain" });
            await getPlatform().files.save(file, `${item.name} licence.txt`);
          } catch (error) {
            say(problem(error, item.name));
          }
        },
      });
    }
    all.push({ id: "source", label: "Source page", run: () => showSource(item.source) });
    return all;
  };

  if (found.length === 0) return <p className="hint">Nothing in your packs by that name</p>;
  if (items[0]?.item.kind === "sound") return <Sounds found={found} use={use} say={say} />;
  return (
    <Grid
      items={found}
      step={48}
      wide
      render={(one) => (
        <Tile
          key={keyOf(one)}
          name={one.item.name}
          picture={one.item.kind === "font" ? <Specimen found={one} /> : <Picture found={one} />}
          actions={actionsFor(one)}
        />
      )}
    />
  );
}
