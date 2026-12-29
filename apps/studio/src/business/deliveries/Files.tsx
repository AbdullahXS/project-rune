/** Every file ever sent, found by what is in it, who got it and when. */
import { useInfiniteQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import type { DeliveredQuery } from "../../api/production.ts";
import { Button, TextField } from "../../ui/primitives.tsx";
import { keys, production, unwrap, useClients } from "../query.ts";
import { href } from "../route.ts";
import { Empty, Failed, Loading, Select, Tools } from "../ui.tsx";
import { fileHash } from "./hash.ts";
import { Matches, sentTo } from "./parts.tsx";

const STATE = { current: "Up to date", changed: "Out of date", replaced: "Replaced" } as const;

type Fields = Record<
  "q" | "colour" | "font" | "recipient" | "client_id" | "since" | "until",
  string
>;
const NONE: Fields = {
  q: "",
  colour: "",
  font: "",
  recipient: "",
  client_id: "",
  since: "",
  until: "",
};

const COLOUR = /^#[0-9a-f]{6}$/i;

/** Only what is filled in; a colour that is still being typed waits. */
export function queryOf(fields: Fields, picture: string | null): DeliveredQuery {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) if (value.trim()) out[key] = value.trim();
  if (out.colour && !COLOUR.test(out.colour)) delete out.colour;
  if (picture) out.picture = picture;
  return out;
}

export function DeliveredFiles({ org }: { org: Org }) {
  const clients = useClients(org.id);
  const [fields, setFields] = useState<Fields>(NONE);
  const [picture, setPicture] = useState<{ name: string; sha: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const wanted = useDeferredValue(queryOf(fields, picture?.sha ?? null));
  const asked = Object.keys(wanted).length > 0;
  const set = (key: keyof Fields) => (value: string) => setFields((f) => ({ ...f, [key]: value }));
  const query = useInfiniteQuery({
    queryKey: keys.of(org.id, "delivery", "files", wanted),
    queryFn: ({ pageParam, signal }) =>
      unwrap(
        production.deliveries.files(
          org.id,
          { ...wanted, ...(pageParam && { cursor: pageParam }) },
          signal,
        ),
      ),
    initialPageParam: "",
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    placeholderData: (before) => before,
  });
  const items = query.data?.pages.flatMap((p) => p.items);

  return (
    <>
      <Tools>
        <input
          type="search"
          className="input"
          aria-label="Text in the file, or its name"
          placeholder="Text or name"
          value={fields.q}
          onChange={(e) => set("q")(e.target.value)}
        />
        <Button aria-expanded={more} onPress={() => setMore(!more)}>
          Filters
        </Button>
      </Tools>
      {more ? (
        <fieldset className="bz-find">
          <legend className="bz-sr">Filters</legend>
          <div className="bz-find-colour">
            <TextField
              label="Colour"
              placeholder="#1a7f64"
              value={fields.colour}
              onChange={set("colour")}
            />
            <input
              type="color"
              aria-label="Choose the colour"
              value={COLOUR.test(fields.colour) ? fields.colour.toLowerCase() : "#000000"}
              onChange={(e) => set("colour")(e.target.value)}
            />
          </div>
          <TextField label="Font" value={fields.font} onChange={set("font")} />
          <TextField label="Recipient" value={fields.recipient} onChange={set("recipient")} />
          <Select
            label="Client"
            value={fields.client_id}
            onChange={set("client_id")}
            options={[
              { value: "", label: "All clients" },
              ...(clients.data ?? []).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <label className="field">
            <span className="field-label">Sent from</span>
            <input
              type="date"
              className="input"
              value={fields.since}
              max={fields.until || undefined}
              onChange={(e) => set("since")(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Sent until</span>
            <input
              type="date"
              className="input"
              value={fields.until}
              min={fields.since || undefined}
              onChange={(e) => set("until")(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Picture used</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const file = e.target.files?.[0];
                setProblem(null);
                if (!file) return setPicture(null);
                fileHash(file).then(
                  (sha) => setPicture({ name: file.name, sha }),
                  () => setProblem("That picture couldn't be read."),
                );
              }}
            />
            {problem ? <span className="field-error">{problem}</span> : null}
          </label>
        </fieldset>
      ) : null}
      {!items ? (
        query.error ? (
          <Failed error={query.error} retry={() => void query.refetch()} />
        ) : (
          <Loading />
        )
      ) : items.length === 0 ? (
        <Empty title={asked ? "Not in any delivered file" : "Nothing sent yet"} />
      ) : (
        <table className="bz-table" aria-busy={query.isPlaceholderData || undefined}>
          <caption className="bz-sr">Delivered files</caption>
          <thead>
            <tr>
              <th scope="col">File</th>
              {asked ? <th scope="col">Found in it</th> : null}
              <th scope="col">Sent with</th>
              <th scope="col">State</th>
            </tr>
          </thead>
          <tbody>
            {items.map((f) => (
              <tr key={f.item_id}>
                <td>
                  <span className="bz-primary">{f.name}</span>
                  <small>
                    {[
                      f.format.toUpperCase(),
                      f.width && f.height ? `${f.width} × ${f.height}` : "",
                      f.project_name,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </td>
                {asked ? (
                  <td>
                    <Matches found={f.found} />
                  </td>
                ) : null}
                <td>
                  <a href={href(org.id, "deliveries", f.delivery_id)}>{f.title}</a>
                  <small>{sentTo(f)}</small>
                </td>
                <td>
                  {f.intended && f.state === "changed"
                    ? "Kept as sent"
                    : f.state
                      ? STATE[f.state]
                      : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {query.hasNextPage ? (
        <div className="bz-more">
          <Button onPress={() => void query.fetchNextPage()}>Load more</Button>
        </div>
      ) : null}
    </>
  );
}
