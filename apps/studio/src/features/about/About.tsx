import { useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { Wordmark } from "../../ui/Brand.tsx";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { Licences } from "./Licences.tsx";
import { facts, type NewsLine, newsFor, parseChangelog, type Release, VERSION } from "./version.ts";
import "./about.css";

const Line = ({ line }: { line: NewsLine }) => (
  <>
    {line.lead ? <strong>{line.lead}</strong> : null}
    {line.text}
  </>
);

export default function About({ onClose }: { onClose: () => void }) {
  const [releases, setReleases] = useState<Release[]>([]);
  const [copied, setCopied] = useState(false);
  const [licences, setLicences] = useState(false);
  useEffect(() => {
    import("../../../../../CHANGELOG.md?raw").then(
      (m) => setReleases(newsFor(parseChangelog(m.default))),
      (error) => reportError(error, "what is new"),
    );
  }, []);
  const part = licences ? "Licences" : "What is new";
  const list = facts();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(list.map((f) => `${f.label}: ${f.value}`).join("\n"));
      setCopied(true);
    } catch (error) {
      reportError(error, "copy version");
    }
  };
  return (
    <Dialog title="About Rune" isOpen onOpenChange={(open) => !open && onClose()}>
      <div className="about">
        <Wordmark height={24} />
        <dl className="about-facts">
          {list.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
        <h3>{part}</h3>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable by keyboard */}
        <section className="about-news" aria-label={part} tabIndex={0}>
          {licences ? <Licences /> : null}
          {(licences ? [] : releases).map((r) => (
            <details key={r.version} open={r.version === VERSION}>
              <summary>
                {r.version}
                <span>{r.version === VERSION ? "This version" : r.date}</span>
              </summary>
              {r.intro ? (
                <p className="about-intro">
                  <Line line={r.intro} />
                </p>
              ) : null}
              {r.groups.map((g) => (
                <div key={g.title}>
                  {g.title ? <h4>{g.title}</h4> : null}
                  <ul>
                    {g.items.map((item) => (
                      <li key={item.lead + item.text}>
                        <Line line={item} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          ))}
        </section>
      </div>
      <div className="dialog-actions">
        <Button variant="ghost" onPress={() => setLicences(!licences)}>
          {licences ? "What is new" : "Licences"}
        </Button>
        <Button onPress={() => void copy()}>{copied ? "Copied" : "Copy details"}</Button>
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
