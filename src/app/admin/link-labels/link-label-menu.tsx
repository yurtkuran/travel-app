"use client";

import { useRef, useState } from "react";

import { ActionMenu, type ActionMenuItem } from "@/components/ui/action-menu";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { maximumLinkLabelLength } from "@/features/places/links";

import {
  deleteLinkLabelAction,
  linkLabelVisibilityAction,
  renameLinkLabelAction,
} from "./actions";

type Dialog = "delete" | "rename";

/**
 * A label's actions in a "more" menu: rename, hide or show, and delete when
 * nothing uses the label. Hiding and showing take effect at once; renaming
 * and deleting open a dialog.
 */
export function LinkLabelMenu({
  canDelete,
  id,
  isActive,
  name,
}: {
  canDelete: boolean;
  id: string;
  isActive: boolean;
  name: string;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Remounts the rename field each time, so a cancelled rename is discarded.
  const [renameKey, setRenameKey] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const visibilityRef = useRef<HTMLFormElement>(null);

  // Focus goes back to the menu button once a dialog closes.
  const closeDialog = () => {
    setDialog(null);
    wrapperRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  const items: ActionMenuItem[] = [
    {
      label: "Rename",
      onSelect: () => {
        setRenameKey((key) => key + 1);
        setDialog("rename");
      },
    },
    {
      label: isActive ? "Hide" : "Show",
      onSelect: () => visibilityRef.current?.requestSubmit(),
    },
    ...(canDelete
      ? [
          {
            label: "Delete",
            onSelect: () => setDialog("delete"),
            tone: "danger" as const,
          },
        ]
      : []),
  ];

  return (
    <div className="link-label-menu" ref={wrapperRef}>
      <ActionMenu items={items} label={`More actions for ${name}`} />
      <form action={linkLabelVisibilityAction} hidden ref={visibilityRef}>
        <input name="labelId" type="hidden" value={id} />
        <input name="intent" type="hidden" value={isActive ? "hide" : "show"} />
      </form>
      <FormConfirmationDialog
        action={renameLinkLabelAction}
        confirmLabel="Rename label"
        description={`Links that use ${name} show the new name everywhere.`}
        eyebrow="Rename label"
        fields={{ labelId: id }}
        onClose={closeDialog}
        open={dialog === "rename"}
        title={`Rename ${name}`}
        variant="secondary"
      >
        <div className="form-field confirmation-dialog__field" key={renameKey}>
          <label htmlFor={`link-label-name-${id}`}>Label</label>
          <input
            defaultValue={name}
            id={`link-label-name-${id}`}
            maxLength={maximumLinkLabelLength}
            name="name"
            required
          />
        </div>
      </FormConfirmationDialog>
      <FormConfirmationDialog
        action={deleteLinkLabelAction}
        confirmLabel="Delete label"
        description={`No links use ${name}. Deleting it removes it from the list of labels for good.`}
        eyebrow="Delete label"
        fields={{ labelId: id }}
        onClose={closeDialog}
        open={dialog === "delete"}
        title={`Delete ${name}?`}
      />
    </div>
  );
}
