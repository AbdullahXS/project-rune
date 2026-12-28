/** Page views per day. Not people: no visitor is recorded at all. */
import { useCallback, useEffect, useState } from "react";
import { type Change, publishing, refusal, type VisitsData } from "./api.ts";

export function Visits({
  id,
  onChange,
}: {
  id: string;
  onChange: (change: Change) => Promise<void>;
}) {
  const [data, setData] = useState<VisitsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await publishing.visits(id);
    if (!r.ok) return setError(refusal(r.error));
    setData(r.data);
  }, [id]);
  useEffect(() => void load(), [load]);

  if (!data) return <p role="status">{error ?? "Loading…"}</p>;
  const total = data.rows.reduce((sum, r) => sum + r.views, 0);
  return (
    <>
      <label className="publish-check">
        <input
          type="checkbox"
          checked={data.counting}
          onChange={(e) => void onChange({ count_visits: e.target.checked }).then(load)}
        />
        Count page views
      </label>
      {data.rows.length ? (
        <>
          <p role="status">{`${total} views in 30 days`}</p>
          <div className="publish-scroll">
            <table className="publish-table">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Page</th>
                  <th scope="col">Views</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={`${r.day} ${r.page}`}>
                    <td>{new Date(`${r.day}T00:00:00`).toLocaleDateString()}</td>
                    <td>{r.page}</td>
                    <td>{r.views}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : data.counting ? (
        <p className="publish-muted">No views yet</p>
      ) : null}
    </>
  );
}
