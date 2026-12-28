/** The files of a sent delivery, made again from their stored designs, into a new draft. */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail } from "../../api/production.ts";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { keys, production } from "../query.ts";
import { go } from "../route.ts";
import { Notice } from "../ui.tsx";

export function MakeAgain({ org, delivery }: { org: Org; delivery: DeliveryDetail }) {
  const client = useQueryClient();
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ draft: string | null; lines: string[] } | null>(null);

  const run = async () => {
    setProgress("Starting…");
    const failed = delivery.items.filter((i) => !i.remakable).map((i) => `${i.name}: no design`);
    const created = await production.deliveries.create(org.id, {
      title: `${delivery.title.slice(0, 180)} (again)`,
      message: delivery.message,
      workspace_id: delivery.workspace_id,
      job_id: delivery.job_id,
      naming_pattern: delivery.naming_pattern,
      folder_pattern: delivery.folder_pattern,
    });
    if (!created.ok) {
      setProgress(null);
      return setProblem({ draft: null, lines: [errorMessage(created.error)] });
    }
    const items = delivery.items.filter((i) => i.remakable);
    const { renderFile, withFiles } = await import("./render.ts");
    for (const [index, item] of items.entries()) {
      setProgress(`File ${index + 1} of ${items.length}`);
      try {
        const got = await production.deliveries.source(org.id, delivery.id, item.id);
        if (!got.ok) throw new Error(errorMessage(got.error));
        const source = got.data;
        const doc = await withFiles(source.project_id, source.document);
        const pageId = source.page_id ?? "";
        const made = await renderFile(
          doc,
          { format: source.export, pageIds: pageId ? [pageId] : [], scales: [source.scale] },
          { pageId, scale: source.scale },
        );
        const added = await production.deliveries.addItem(org.id, created.data.id, made.file, {
          name: source.name,
          width: source.width,
          height: source.height,
          from_item_id: item.id,
        });
        if (!added.ok) throw new Error(errorMessage(added.error));
      } catch (e) {
        failed.push(`${item.name}: ${e instanceof Error ? e.message : "couldn't be made"}`);
      }
    }
    setProgress(null);
    await client.invalidateQueries({ queryKey: keys.org(org.id) });
    if (failed.length) setProblem({ draft: created.data.id, lines: failed });
    else go(org.id, "deliveries", created.data.id);
  };

  return (
    <>
      <Button isDisabled={progress !== null} onPress={() => void run()}>
        {progress ?? "Make again"}
      </Button>
      {problem ? (
        <Dialog title="Not made again" isOpen onOpenChange={(o) => !o && setProblem(null)}>
          {problem.lines.map((line) => (
            <Notice key={line} tone="error">
              {line}
            </Notice>
          ))}
          <div className="dialog-actions">
            <Button onPress={() => setProblem(null)}>Close</Button>
            {problem.draft ? (
              <Button
                variant="primary"
                onPress={() => go(org.id, "deliveries", problem.draft as string)}
              >
                Open draft
              </Button>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
