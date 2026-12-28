/** From a link: one address, a picture or a sheet. */
import { useEffect, useRef, useState } from "react";
import { run } from "../../editor/commands.ts";
import { dataFrom, setData } from "../../editor/editorial/commands.ts";
import { useEditorStore } from "../../editor/store-context.tsx";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { targetOf } from "../fit/frame.ts";
import { OnlineError } from "../online/net.ts";
import { put } from "../online/take.ts";
import { FillCredit } from "./FillCredit.tsx";
import { addressOf, type LinkKind, pictureFrom, tableFrom } from "./link.ts";
import "./link.css";

export default function LinkView({ say }: { say: (message: string) => void }) {
  const store = useEditorStore();
  const [kind, setKind] = useState<LinkKind>("picture");
  const [typed, setTyped] = useState("");
  const [working, setWorking] = useState(false);
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  const [target] = useState(() => targetOf(store));
  const stop = useRef(new AbortController());
  useEffect(() => {
    stop.current = new AbortController();
    return () => stop.current.abort();
  }, []);

  const get = async (how: "place" | "keep") => {
    const signal = stop.current.signal;
    setWorking(true);
    setAdded(null);
    say("Downloading");
    try {
      const address = addressOf(typed);
      if (kind === "sheet") {
        const table = await tableFrom(address, signal);
        const made = dataFrom(table, new URL(address).hostname);
        if (!made) throw new OnlineError("The sheet needs a row of names and one record.");
        if (!setData(store, made.data)) throw new OnlineError("The data could not be added.");
        say(`${made.data.rows.length} records are in Tables and data`);
      } else {
        const asset = await pictureFrom(address, signal);
        signal.throwIfAborted();
        put(store, asset, how, target);
        setAdded({ id: asset.id, name: asset.name });
        say(how === "place" ? `Placed ${asset.name}` : `${asset.name} is in Assets`);
      }
    } catch (error) {
      if (signal.aborted) return;
      say(error instanceof OnlineError ? error.message : "It could not be added.");
    }
    setWorking(false);
  };

  return (
    <div className="from-link">
      <Segmented
        label="What the address gives"
        value={kind}
        onChange={(next) => {
          setKind(next);
          setAdded(null);
        }}
        options={[
          { id: "picture", label: "Picture" },
          { id: "sheet", label: "Spreadsheet" },
        ]}
      />
      <form
        className="stock-search"
        onSubmit={(e) => {
          e.preventDefault();
          void get(kind === "picture" ? "place" : "keep");
        }}
      >
        <input
          type="url"
          aria-label="Address"
          placeholder="https://"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="btn" disabled={working || !typed.trim()}>
          {kind === "picture" ? "Place" : "Import"}
        </button>
        {kind === "picture" ? (
          <Button isDisabled={working || !typed.trim()} onPress={() => void get("keep")}>
            Keep
          </Button>
        ) : null}
      </form>
      {added ? (
        <FillCredit
          key={added.id}
          assetId={added.id}
          name={added.name}
          onSaved={() => {
            setAdded(null);
            say("Credit saved");
          }}
        />
      ) : null}
    </div>
  );
}
