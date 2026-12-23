/** A token or signing secret, shown this once. */
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";

export function Secret({
  title,
  label,
  value,
  onClose,
}: {
  title: string;
  label: string;
  value: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title={title} isOpen onOpenChange={(o) => !o && onClose()}>
      <p>Copy it now. It can't be shown again.</p>
      <input
        className="input bz-link"
        readOnly
        aria-label={label}
        value={value}
        onFocus={(e) => e.target.select()}
      />
      <div className="dialog-actions">
        <Button
          onPress={() =>
            void navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button variant="primary" onPress={onClose}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
