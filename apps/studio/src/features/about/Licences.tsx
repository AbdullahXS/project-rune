import { useEffect, useState } from "react";

/** Written when Rune is built: vite.config.ts, and apps/desktop/scripts/app-licences.mjs for the apps. */
const FILES = ["/licenses.md", "/licenses-app.txt"];

async function read(name: string): Promise<string> {
  const answer = await fetch(name);
  // Many servers answer an unknown address with the page itself.
  const page = answer.headers.get("content-type")?.includes("text/html");
  return answer.ok && !page ? answer.text() : "";
}

/** What Rune is made with, in the words of its authors. */
export function Licences() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    Promise.all(FILES.map((name) => read(name).catch(() => ""))).then((found) =>
      setText(found.filter(Boolean).join("\n\n") || "The licences could not be opened."),
    );
  }, []);
  return <pre>{text ?? "Opening…"}</pre>;
}
