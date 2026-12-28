/** More pixels for a picture that is too small, twice or four times as wide. */
import type { ImageAsset } from "@rune/document";
import { fits, type Pixels } from "@rune/local-ai";
import { useState } from "react";
import { Amount } from "../editor/vector/Amount.tsx";
import { Button, Dialog, Segmented } from "../ui/primitives.tsx";
import { useJob } from "./ai.ts";
import { fileOf } from "./cut.ts";
import { ModelsDialog } from "./ModelsDialog.tsx";
import { Progress } from "./Progress.tsx";
import "./local-ai.css";

export function EnlargeDialog({
  source,
  onDone,
  onClose,
}: {
  source: ImageAsset;
  onDone: (picture: Pixels) => Promise<string | null>;
  onClose: () => void;
}) {
  const { width, height } = source.storage;
  const [factor, setFactor] = useState<"2" | "4">("2");
  const [clean, setClean] = useState(25);
  const job = useJob();
  const times = Number(factor) as 2 | 4;
  const possible = fits(width, height, times);

  const go = async () => {
    const file = await job.step("Reading", () => fileOf(source.storage));
    if (!file) return;
    const out = await job.run(
      "enlarge",
      { picture: file, factor: times, clean: clean / 100 },
      "Enlarging",
    );
    if (!out) return;
    const problem = await job.step("Keeping", () => onDone(out.picture));
    if (problem) job.setProblem(problem);
  };

  return (
    <>
      <Dialog title="Enlarge" isOpen onOpenChange={(open) => !open && onClose()}>
        <div className="lai-form">
          <Segmented
            label="How much"
            value={factor}
            onChange={setFactor}
            options={[
              { id: "2", label: "2×" },
              { id: "4", label: "4×" },
            ]}
          />
          <p className="lai-small">
            {width} × {height} → {width * times} × {height * times}
          </p>
          <Amount
            label="Remove flaws"
            value={clean}
            min={0}
            max={100}
            neutral={25}
            ends={["Faithful", "Clean"]}
            onChange={setClean}
          />
          {job.working ? <Progress working={job.working} onCancel={job.cancel} /> : null}
          {!possible || job.problem ? (
            <p role="alert" className="field-error">
              {job.problem ?? "The result would be too large."}
            </p>
          ) : null}
        </div>
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={!possible || job.working !== null}
            onPress={() => void go()}
          >
            Enlarge
          </Button>
        </div>
      </Dialog>
      {job.needs ? <ModelsDialog wanted={job.needs} onClose={job.settled} /> : null}
    </>
  );
}
