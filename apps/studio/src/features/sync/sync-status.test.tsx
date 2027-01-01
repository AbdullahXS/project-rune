import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EditorSyncStatus } from "./EditorSyncStatus.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const answers: ((dirty: boolean) => void)[] = [];
vi.mock("../../platform/index.ts", () => ({
  getPlatform: () => ({
    projects: {
      getSummary: () =>
        new Promise((resolve) => {
          answers.push((dirtySinceSync) => resolve({ cloud: { dirtySinceSync, conflict: null } }));
        }),
    },
  }),
}));
const idle = { phase: "idle" };
const session = { status: "signedIn" };
vi.mock("../../sync/hooks.ts", () => ({
  useSession: () => session,
  useLinks: () => 0,
  useSyncStatus: () => idle,
}));
vi.mock("../../sync/instance.ts", () => ({
  getSyncEngine: () => ({ localOnlyFiles: async () => [] }),
}));
vi.mock("../../editor/reopen-context.tsx", () => ({ useReopenEditor: () => () => {} }));

// The status is there only where there is something to sync with (ADR-0060).
vi.stubEnv("VITE_RUNE_SERVER", "1");

it("does not say Synced between a change being saved and its upload", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const show = (unsaved: boolean) =>
    act(async () =>
      root.render(
        <EditorSyncStatus
          projectId="d_1"
          projectName="Poster"
          unsaved={unsaved}
          flush={async () => {}}
        />,
      ),
    );
  const answer = (dirty: boolean) => act(async () => answers.at(-1)?.(dirty));
  await show(false);
  await answer(false);
  expect(host.textContent).toBe("Synced");
  await show(true);
  expect(host.textContent).toBe("Changes not synced");
  await answer(false);
  // Saved on this device; what is known of the cloud is from before that.
  await show(false);
  expect(host.textContent).toBe("Changes not synced");
  await answer(true);
  expect(host.textContent).toBe("Changes not synced");
  act(() => root.unmount());
});
