/** Search everything in the organisation that this person may see. Ctrl+K or ⌘K. */
import { useQuery } from "@tanstack/react-query";
import { Search as SearchIcon } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import type { SearchHit } from "../../api/production.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { keys, production, unwrap } from "../query.ts";
import { href } from "../route.ts";

const PLACE: Record<SearchHit["type"], { label: string; to: (org: string, id: string) => string }> =
  {
    project: { label: "Project", to: (o, id) => href(o, "projects", id) },
    job: { label: "Job", to: (o, id) => href(o, "production", id) },
    request: { label: "Request", to: (o, id) => href(o, "production", `request-${id}`) },
    client: { label: "Client", to: (o, id) => href(o, "clients", id) },
    resource: { label: "File", to: (o, id) => href(o, "resources", id) },
    delivery: { label: "Delivery", to: (o, id) => href(o, "deliveries", id) },
  };

function Results({ org, onClose }: { org: Org; onClose: () => void }) {
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim());
  const [active, setActive] = useState(0);
  const query = useQuery({
    queryKey: keys.of(org.id, "search", q),
    queryFn: () => unwrap(production.search(org.id, q)),
    enabled: q.length >= 2,
  });
  const hits = q.length >= 2 ? (query.data ?? []) : [];
  const go = (hit: SearchHit) => {
    onClose();
    window.location.hash = PLACE[hit.type].to(org.id, hit.id);
  };
  return (
    <>
      <input
        className="input bz-search-field"
        role="combobox"
        aria-label={`Search ${org.name}`}
        aria-expanded={hits.length > 0}
        aria-controls="bz-hits"
        aria-activedescendant={hits[active] ? `hit-${hits[active].id}` : undefined}
        // biome-ignore lint/a11y/noAutofocus: opening search means typing
        autoFocus
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (hits.length ? (a + step + hits.length) % hits.length : 0));
          } else if (e.key === "Enter" && hits[active]) {
            e.preventDefault();
            go(hits[active]);
          }
        }}
      />
      <div className="bz-hits" id="bz-hits" role="listbox" aria-label="Results">
        {hits.map((hit, i) => (
          <div
            key={hit.id}
            id={`hit-${hit.id}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            onPointerEnter={() => setActive(i)}
            onClick={() => go(hit)}
            onKeyDown={(e) => e.key === "Enter" && go(hit)}
          >
            <span>{hit.title}</span>
            <small>{PLACE[hit.type].label}</small>
          </div>
        ))}
      </div>
      <p className={hits.length ? "bz-sr" : "hint"} role="status">
        {q.length < 2
          ? "Type at least two letters."
          : query.isFetching
            ? "Searching…"
            : query.error
              ? query.error.message
              : hits.length === 0
                ? "Nothing matches."
                : `${hits.length} result${hits.length === 1 ? "" : "s"}`}
      </p>
    </>
  );
}

export function Search({ org }: { org: Org }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <Button
        variant="ghost"
        className="bz-search-open"
        aria-keyshortcuts="Control+K Meta+K"
        onPress={() => setOpen(true)}
      >
        <SearchIcon size={15} aria-hidden />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </Button>
      {open ? (
        <Dialog title="Search" isOpen onOpenChange={setOpen}>
          <Results org={org} onClose={() => setOpen(false)} />
        </Dialog>
      ) : null}
    </>
  );
}
