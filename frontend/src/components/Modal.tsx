import { useEffect } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode, RefObject } from "react";
import { X } from "lucide-react";

interface ModalProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  titleId: string;
  title: string;
  closeLabel: string;
  wide?: boolean;
  dismissOnBackdrop?: boolean;
  onClose: () => void;
  onEscape?: () => void;
  children: ReactNode;
}

export default function Modal({
  dialogRef,
  titleId,
  title,
  closeLabel,
  wide = false,
  dismissOnBackdrop = false,
  onClose,
  onEscape,
  children,
}: ModalProps) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      if (onEscape) {
        event.preventDefault();
        onEscape();
      }
    };
    dialog.addEventListener("close", onClose);
    dialog.addEventListener("cancel", onCancel);
    if (!dialog.open) dialog.showModal();
    return () => {
      dialog.removeEventListener("close", onClose);
      dialog.removeEventListener("cancel", onCancel);
    };
  }, [dialogRef, onClose, onEscape]);

  const close = () => dialogRef.current?.close();

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "Escape") event.stopPropagation();
  };

  const onMouseDown = (event: MouseEvent<HTMLDialogElement>) => {
    if (dismissOnBackdrop && event.target === event.currentTarget) close();
  };

  return (
    <dialog
      ref={dialogRef}
      className={wide ? "dialog dialog-wide" : "dialog"}
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
    >
      <header className="dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-btn" aria-label={closeLabel} title="Close" onClick={close}>
          <X size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
