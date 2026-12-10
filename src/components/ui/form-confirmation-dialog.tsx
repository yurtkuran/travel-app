"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

function DialogActions({
  cancelLabel,
  close,
  confirmLabel,
  onPendingChange,
  variant,
}: {
  cancelLabel: string;
  close: () => void;
  confirmLabel: string;
  onPendingChange: (pending: boolean) => void;
  variant: "danger" | "secondary";
}) {
  const { pending } = useFormStatus();
  useEffect(() => {
    onPendingChange(pending);
  }, [onPendingChange, pending]);
  return (
    <div className="confirmation-dialog__actions">
      <button
        className="button-secondary"
        disabled={pending}
        onClick={close}
        type="button"
      >
        {cancelLabel}
      </button>
      <button
        className={variant === "danger" ? "button-danger" : "button-primary"}
        disabled={pending}
        type="submit"
      >
        {pending ? "Working…" : confirmLabel}
      </button>
    </div>
  );
}

export function FormConfirmationDialog({
  action,
  cancelLabel = "Cancel",
  children,
  confirmLabel,
  description,
  eyebrow = "Please confirm",
  fields,
  onClose,
  open,
  title,
  triggerLabel,
  triggerVariant,
  variant = "danger",
}: {
  action: (formData: FormData) => Promise<void> | void;
  cancelLabel?: string;
  /** Extra form fields shown between the description and the actions. */
  children?: React.ReactNode;
  confirmLabel: string;
  description: string;
  eyebrow?: string;
  fields: Record<string, string>;
  /** Called when the dialog closes, for a dialog opened with `open`. */
  onClose?: () => void;
  /**
   * Opens the dialog from elsewhere, such as a menu, instead of from its own
   * trigger button; the trigger is then not shown.
   */
  open?: boolean;
  title: string;
  /** The trigger button's text, when `open` is not given. */
  triggerLabel?: string;
  /** The trigger button's style; defaults to match `variant`. */
  triggerVariant?: "danger" | "secondary";
  variant?: "danger" | "secondary";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const descriptionId = useId();
  const titleId = useId();
  const [pending, setPending] = useState(false);
  const close = () => dialogRef.current?.close();
  const isControlled = open !== undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || open === undefined) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      {isControlled ? null : (
        <button
          className={
            (triggerVariant ?? variant) === "danger"
              ? "button-danger"
              : "button-secondary"
          }
          onClick={() => dialogRef.current?.showModal()}
          type="button"
        >
          {triggerLabel}
        </button>
      )}
      <dialog
        aria-describedby={descriptionId}
        aria-labelledby={titleId}
        className="confirmation-dialog"
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
        onClose={onClose}
        ref={dialogRef}
      >
        <form action={action} className="confirmation-dialog__content">
          {Object.entries(fields).map(([name, value]) => (
            <input key={name} name={name} type="hidden" value={value} />
          ))}
          <p className="eyebrow">{eyebrow}</p>
          <h2 id={titleId}>{title}</h2>
          <p id={descriptionId}>{description}</p>
          {children}
          <DialogActions
            cancelLabel={cancelLabel}
            close={close}
            confirmLabel={confirmLabel}
            onPendingChange={setPending}
            variant={variant}
          />
        </form>
      </dialog>
    </>
  );
}
