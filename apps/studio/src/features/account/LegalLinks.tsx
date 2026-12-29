/** Privacy, terms and contact of whoever runs the server. Nothing where they have not said. */
import { useEffect, useState } from "react";
import { api } from "../../api/client.ts";
import { type Capabilities, createEndpoints } from "../../api/endpoints.ts";

/** The address of a page, or a mailbox. */
export const contactHref = (contact: string) =>
  /^https?:/.test(contact) ? contact : `mailto:${contact}`;

export function LegalLinks() {
  const [legal, setLegal] = useState<Capabilities["legal"]>();
  useEffect(() => {
    let here = true;
    // Without an answer there is nothing to link to.
    void createEndpoints(api)
      .capabilities()
      .then((r) => here && r.ok && setLegal(r.data.legal));
    return () => {
      here = false;
    };
  }, []);
  const links = [
    ["Privacy", legal?.privacy],
    ["Terms", legal?.terms],
    ["Contact", legal?.contact && contactHref(legal.contact)],
  ].filter((l): l is [string, string] => Boolean(l[1]));
  if (!links.length) return null;
  return (
    <nav className="legal-links" aria-label="Legal">
      {links.map(([label, address]) => (
        <a key={label} href={address} target="_blank" rel="noopener noreferrer">
          {label}
        </a>
      ))}
    </nav>
  );
}
