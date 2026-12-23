import { Share } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { Button } from "../../ui/primitives.tsx";

const ExportDialog = lazy(() =>
  import("./ExportDialog.tsx").then((m) => ({ default: m.ExportDialog })),
);

export function ExportButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="primary" onPress={() => setOpen(true)}>
        <Share size={14} aria-hidden /> Export
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <ExportDialog onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
