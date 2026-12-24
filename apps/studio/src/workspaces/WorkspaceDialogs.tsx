/** The dialogs that belong to a kind of work. Loaded when the first of them opens. */
import { PictureChooser } from "./PictureChooser.tsx";
import { RepeatPreview } from "./RepeatPreview.tsx";
import { SpeakerView } from "./SpeakerView.tsx";
import type { WorkspaceDialog } from "./view-state.ts";
import "./dialogs.css";

export default function WorkspaceDialogs({
  name,
  onClose,
}: {
  name: WorkspaceDialog;
  onClose: () => void;
}) {
  if (name === "photo") return <PictureChooser onClose={onClose} />;
  if (name === "tile") return <RepeatPreview onClose={onClose} />;
  if (name === "speaker") return <SpeakerView onClose={onClose} />;
  return null;
}
