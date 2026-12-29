/** Which client links show nothing yet, and the way to prepare them now. */
import type { Org } from "../../api/endpoints.ts";
import { Button } from "../../ui/primitives.tsx";
import { href } from "../route.ts";
import { Notice } from "../ui.tsx";
import { useWaiting } from "./view/waiting.ts";

export function WaitingLinks({ org, reviewId }: { org: Org; reviewId?: string }) {
  const { reviews, now, problems, prepare } = useWaiting(org);
  const shown = reviewId ? reviews.filter((r) => r.id === reviewId) : reviews;
  if (shown.length === 0) return null;
  const one = shown.length === 1;
  return (
    <Notice>
      <div className="bz-waiting">
        <div>
          <strong>
            {one ? "A client link is waiting" : `${shown.length} client links are waiting`}
          </strong>
          <p>
            Clients now get only what they are to see. Rune draws that once for{" "}
            {one ? "this review" : "these reviews"}; the links, comments and approvals stay.
          </p>
          <ul>
            {shown.map((r) => (
              <li key={r.id}>
                {reviewId ? null : (
                  <a href={href(org.id, "reviews", r.id)}>
                    {r.title}, round {r.round}
                  </a>
                )}
                {now === r.id ? <span>Preparing…</span> : null}
                {problems.has(r.id) && now !== r.id ? (
                  <span className="field-error">{problems.get(r.id)}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
        <Button isDisabled={now !== null} onPress={() => void prepare()}>
          Prepare now
        </Button>
      </div>
    </Notice>
  );
}
