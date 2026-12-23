/** Small pieces used across production, reviews and deliveries. */
import { useState } from "react";
import { localChosen } from "../api/local.ts";
import { Button, Dialog } from "../ui/primitives.tsx";
import { useSite } from "./query.ts";

export const shareUrl = (site: string, token: string) =>
  `${site}#/share?token=${encodeURIComponent(token)}`;

/** A link into a workspace that lives on one computer opens nowhere else. */
export const LocalLinkNote = () =>
  localChosen() ? (
    <p className="notice">
      This workspace is only on this computer. Others can open links when Rune runs on a server.
    </p>
  ) : null;

/** Share links are shown once: the server keeps only a hash. */
export function IssuedLinks({
  links,
  onClose,
}: {
  links: { who: string; token: string; emailed: boolean }[];
  onClose: () => void;
}) {
  const site = useSite();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Dialog title="Share links" isOpen onOpenChange={(o) => !o && onClose()}>
      <LocalLinkNote />
      <p>Copy them now. For security they can't be shown again.</p>
      <ul className="bz-list">
        {links.map((l) => (
          <li key={l.token} className="bz-item">
            <strong>{l.who}</strong>
            <small>
              {l.emailed ? "An email with this link is queued." : "Not emailed: send it yourself."}
            </small>
            <input
              className="input bz-link"
              readOnly
              aria-label={`Link for ${l.who}`}
              value={shareUrl(site, l.token)}
              onFocus={(e) => e.target.select()}
            />
            <Button
              onPress={() =>
                void navigator.clipboard.writeText(shareUrl(site, l.token)).then(
                  () => setCopied(l.token),
                  () => setCopied(null),
                )
              }
            >
              {copied === l.token ? "Copied" : "Copy"}
            </Button>
          </li>
        ))}
      </ul>
      <div className="dialog-actions">
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

export function Field({
  label,
  type = "date",
  value,
  onChange,
  list,
  maxLength,
}: {
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  list?: string;
  maxLength?: number;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        className="input"
        type={type}
        value={value}
        list={list}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function saveBlob(blob: Blob, name: string) {
  return import("../platform/index.ts").then((m) => m.getPlatform().files.save(blob, name));
}
