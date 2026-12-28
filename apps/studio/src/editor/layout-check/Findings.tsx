import type { RuneDocument } from "@rune/document";
import type { LayoutFinding } from "./measure.ts";
import { elementName, KIND_LABEL } from "./names.ts";
import "./layout-check.css";

/** One row per problem; choosing it selects the elements. */
export function Findings({
  doc,
  findings,
  onShow,
}: {
  doc: RuneDocument;
  findings: readonly LayoutFinding[];
  onShow: (finding: LayoutFinding) => void;
}) {
  return (
    <ul className="lc-list">
      {findings.map((finding) => {
        const names = finding.nodeIds.map((id) => elementName(doc, id)).join(" · ");
        return (
          <li key={`${finding.pageId}:${finding.kind}:${finding.nodeIds.join()}`}>
            <button
              type="button"
              className="lc-item"
              data-kind={finding.kind}
              onClick={() => onShow(finding)}
            >
              <strong>{KIND_LABEL[finding.kind]}</strong>
              <span>{names}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
