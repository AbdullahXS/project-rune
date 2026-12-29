/** A published form collects personal data: visitors should be able to read what happens to it. */
import type { RuneDocument } from "@rune/document";

const NAMED = /privac|datenschutz|confidential|données personnelles|data protection/i;

/** Whether a published page has a form, and nothing on the site leads to a text about privacy. */
export function formWithoutPrivacy(doc: RuneDocument): boolean {
  const nodes = Object.values(doc.nodes);
  if (!nodes.some((n) => n.type === "frame" && n.props.form)) return false;
  const links = nodes.flatMap((n) => {
    const props = n.props as {
      href?: string;
      text?: string;
      label?: string;
      runs?: { href?: string; text?: string }[];
    };
    const own = props.href ? [`${props.href} ${props.text ?? props.label ?? ""}`] : [];
    return [...own, ...(props.runs ?? []).flatMap((r) => (r.href ? [`${r.href} ${r.text}`] : []))];
  });
  const slugs = Object.values(doc.pages).filter((p) => NAMED.test(`${p.slug} ${p.name}`));
  return !links.some((l) => NAMED.test(l)) && slugs.length === 0;
}

export const FORM_WARNING =
  "The form asks for personal data. Add a link to your privacy text beside it.";
