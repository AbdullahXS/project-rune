import { Captions } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { canCompile } from "../platform/compiled.ts";
import { Button } from "../ui/primitives.tsx";

const SubtitlesDialog = lazy(() => import("./SubtitlesDialog.tsx"));

/** Above the asset list: subtitles from a recording. */
export function SpeechAction() {
  const [open, setOpen] = useState(false);
  if (!canCompile()) return null;
  return (
    <>
      <Button aria-label="Subtitles from speech" onPress={() => setOpen(true)}>
        <Captions size={18} strokeWidth={1.5} aria-hidden /> Subtitles
      </Button>
      {open ? (
        <Suspense fallback={null}>
          <SubtitlesDialog onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
