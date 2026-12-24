/** Create as a panel of the editor: a full dialog over the page. */

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Heading, Modal, ModalOverlay, Dialog as RacDialog } from "react-aria-components";
import { IconButton } from "../ui/primitives.tsx";
import CreateStudio from "./CreateStudio.tsx";
import "./create.css";

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      className="overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && onClose()}
    >
      <Modal>
        <RacDialog className="sheet">
          <header className="sheet-head">
            <Heading slot="title">{title}</Heading>
            <IconButton icon={X} label={`Close ${title}`} onPress={onClose} />
          </header>
          {children}
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}

export default function CreatePanel({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="Create" onClose={onClose}>
      <CreateStudio onClose={onClose} />
    </Sheet>
  );
}
