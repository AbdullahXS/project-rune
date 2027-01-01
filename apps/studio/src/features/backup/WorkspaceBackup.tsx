import { useState } from "react";
import { chooseLocal, localChosen } from "../../api/local.ts";
import { apiBase } from "../../api/server.ts";
import { getPlatform } from "../../platform/index.ts";
import type { Steps } from "../../platform/types.ts";
import { Button } from "../../ui/primitives.tsx";

/** Does the work with its progress on the screen, and says what went wrong. */
export type Run = (what: string, work: (steps: Steps) => Promise<void>) => Promise<void>;

/** Clients, jobs and deliveries on this computer: a file of their own, and back. */
export function WorkspaceBackup({ kept, busy, run }: { kept: boolean; busy: boolean; run: Run }) {
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState("");

  const backup = () => {
    setSaid("");
    const now = new Date();
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    return run("Saving the workspace", async (steps) => {
      const missing = await getPlatform().workspaceFolder?.backup(
        `Rune workspace ${day}.runeworkspace`,
        steps,
      );
      if (typeof missing !== "number") return;
      const lost = missing === 1 ? "1 file was missing." : `${missing} files were missing.`;
      setSaid(`The workspace is saved.${missing > 0 ? ` ${lost}` : ""}`);
    });
  };
  const show = () =>
    run("Opening the folder", async () => void (await getPlatform().workspaceFolder?.show()));
  const restore = () => {
    setAsking(false);
    setSaid("");
    return run("Restoring the workspace", async (steps) => {
      if (!(await getPlatform().workspaceFolder?.restore(steps))) return;
      if (localChosen() || apiBase() === null) chooseLocal();
      else setSaid("The workspace is back. Sign out, then choose “Use on this computer”.");
    });
  };

  return (
    <section id="backup-workspace-part" aria-labelledby="backup-workspace">
      <div>
        <h3 id="backup-workspace">Clients, jobs and deliveries</h3>
        {asking ? (
          <p>
            The workspace of the file opens here. The one you have now is put aside, not deleted.
          </p>
        ) : kept ? (
          <p>In a file of their own. It is not encrypted: whoever has it can open the workspace.</p>
        ) : (
          <p>Bring the workspace of another computer here.</p>
        )}
        <p role="status">{said}</p>
        <div className="row">
          {asking ? (
            <>
              <Button onPress={() => setAsking(false)}>Cancel</Button>
              <Button variant="primary" onPress={() => void restore()}>
                Choose file…
              </Button>
            </>
          ) : (
            <>
              {kept ? (
                <Button isDisabled={busy} onPress={() => void backup()}>
                  Back up…
                </Button>
              ) : null}
              <Button isDisabled={busy} onPress={() => (kept ? setAsking(true) : void restore())}>
                Restore…
              </Button>
              {kept ? (
                // Where one that was put aside is found, to look at or to delete.
                <Button variant="ghost" isDisabled={busy} onPress={() => void show()}>
                  Show folder
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
