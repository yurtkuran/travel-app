"use client";

import { useRef, useState } from "react";

import { ActionMenu } from "@/components/ui/action-menu";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import type { MediaItem } from "@/features/media/server/media";

import {
  deleteMediaAction,
  replaceMediaAction,
  updateMediaDetailsAction,
} from "./actions";
import { MediaAltFields } from "./media-alt-fields";

type Dialog = "edit" | "remove" | "replace";

/**
 * The less frequent image actions, kept in a "more" menu so the card shows
 * only the reorder buttons. Each item opens its own dialog.
 */
export function MediaCardMenu({
  item,
  name,
  placeId,
}: {
  item: Pick<MediaItem, "altText" | "caption" | "id" | "isDecorative">;
  /** How the image is referred to, such as "the cover image" or "image 3". */
  name: string;
  placeId: string;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Remounts the edit fields each time, so a cancelled edit is discarded.
  const [editKey, setEditKey] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const fields = { mediaId: item.id, placeId };

  const openDialog = (next: Dialog) => {
    if (next === "edit") setEditKey((key) => key + 1);
    setDialog(next);
  };

  // Focus goes back to the menu button once a dialog closes.
  const closeDialog = () => {
    setDialog(null);
    wrapperRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  return (
    <div className="media-card__menu" ref={wrapperRef}>
      <ActionMenu
        items={[
          { label: "Edit details", onSelect: () => openDialog("edit") },
          { label: "Replace image", onSelect: () => openDialog("replace") },
          {
            label: "Remove image",
            onSelect: () => openDialog("remove"),
            tone: "danger",
          },
        ]}
        label={`More actions for ${name}`}
      />
      <FormConfirmationDialog
        action={updateMediaDetailsAction}
        confirmLabel="Save details"
        description="Change the caption and how the image is described to people using screen readers."
        eyebrow="Edit image"
        fields={fields}
        onClose={closeDialog}
        open={dialog === "edit"}
        title={`Edit ${name}`}
        variant="secondary"
      >
        <div className="form-grid media-details-form" key={editKey}>
          <div className="form-field">
            <label htmlFor={`media-caption-${item.id}`}>
              Caption (optional)
            </label>
            <input
              defaultValue={item.caption ?? ""}
              id={`media-caption-${item.id}`}
              maxLength={500}
              name="caption"
            />
          </div>
          <MediaAltFields
            idPrefix={`media-${item.id}`}
            initialAltText={item.altText ?? ""}
            initialIsDecorative={item.isDecorative}
          />
        </div>
      </FormConfirmationDialog>
      <FormConfirmationDialog
        action={replaceMediaAction}
        confirmLabel="Replace image"
        description="Choose a JPEG, PNG, or WebP up to 10 MB. The caption, alternative text, and position stay the same."
        eyebrow="Replace image"
        fields={fields}
        onClose={closeDialog}
        open={dialog === "replace"}
        title={`Replace ${name}`}
        variant="secondary"
      >
        <div className="form-field confirmation-dialog__field">
          <label htmlFor={`media-replace-${item.id}`}>New image</label>
          <input
            accept="image/jpeg,image/png,image/webp"
            id={`media-replace-${item.id}`}
            name="replacement"
            required
            type="file"
          />
        </div>
      </FormConfirmationDialog>
      <FormConfirmationDialog
        action={deleteMediaAction}
        confirmLabel="Remove image"
        description="This permanently removes the optimized image files and their metadata from the place."
        fields={fields}
        onClose={closeDialog}
        open={dialog === "remove"}
        title={`Remove ${name}?`}
      />
    </div>
  );
}
