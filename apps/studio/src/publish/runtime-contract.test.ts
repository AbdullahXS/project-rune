/**
 * The publishing server keeps no uploaded script: it serves its own copy of the two scripts a
 * website export writes (ADR-0029). This holds that copy to what the compiler writes now.
 * After a change to either script: `pnpm --filter @rune/studio test runtime-contract -u`.
 */
import { interactionData, interactionScript, MOTION_SCRIPT } from "@rune/compiler";
import { createDocument } from "@rune/document";
import { expect, test } from "vitest";

test("the server's copy of the website scripts matches the compiler", async () => {
  const doc = createDocument({ name: "Contract", kind: "website" });
  const parts = interactionScript(doc).split(JSON.stringify(interactionData(doc)));
  expect(parts).toHaveLength(2);
  await expect(
    `${JSON.stringify({ motion: MOTION_SCRIPT, interactions: parts }, null, 2)}\n`,
  ).toMatchFileSnapshot("../../../../backend/app/contracts/publish-runtime.json");
});
