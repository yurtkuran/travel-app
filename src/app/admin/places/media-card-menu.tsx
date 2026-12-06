"use client";

import { faEllipsisVertical } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useRef, useState } from "react";

import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import type { MediaItem } from "@/features/media/server/media";

import {
  deleteMediaAction,
  replaceMediaAction,
  updateMediaDetailsAction,
} from "./actions";
import { MediaAltFields } from "./media-alt-fields";

type Dialog = "edit" | "remove" | "replace";

const menuItems: { dialog: Dialog; label: string }[] = [
  { dialog: "edit", label: "Edit details" },
  { dialog: "replace", label: "Replace image" },
  { dialog: "remove", label: "Remove image" },
];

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
  const [isOpen, setIsOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  // Remounts the edit fields each time, so a cancelled edit is discarded.
  const [editKey, setEditKey] = useState(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const fields = { mediaId: item.id, placeId };

  const menuButtons = () =>
    Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    );

  useEffect(() => {
    if (!isOpen) return;
    menuButtons()[0]?.focus();
    const closeOnOutside = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [isOpen]);

  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    const buttons = menuButtons();
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (next: number) =>
      buttons[(next + buttons.length) % buttons.length]?.focus();
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(buttons.length - 1);
    else if (event.key === "Escape" || event.key === "Tab") {
      setIsOpen(false);
      if (event.key === "Escape") buttonRef.current?.focus();
      if (event.key === "Tab") return;
    } else return;
    event.preventDefault();
  };

  const openDialog = (next: Dialog) => {
    setIsOpen(false);
    if (next === "edit") setEditKey((key) => key + 1);
    setDialog(next);
  };

  const closeDialog = () => {
    setDialog(null);
    buttonRef.current?.focus();
  };

  return (
    <div className="media-card__menu" ref={wrapperRef}>
      <button
        aria-controls={`media-menu-${item.id}`}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`More actions for ${name}`}
        className="button-secondary button-icon"
        onClick={() => setIsOpen((open) => !open)}
        ref={buttonRef}
        title="More actions"
        type="button"
      >
        <FontAwesomeIcon icon={faEllipsisVertical} />
      </button>
      <ul
        aria-label={`Actions for ${name}`}
        className="media-card__menu-list"
        hidden={!isOpen}
        id={`media-menu-${item.id}`}
        onKeyDown={onMenuKeyDown}
        ref={menuRef}
        role="menu"
      >
        {menuItems.map(({ dialog: target, label }) => (
          <li key={target} role="none">
            <button
              className={
                target === "remove" ? "media-card__menu-item--danger" : ""
              }
              onClick={() => openDialog(target)}
              role="menuitem"
              tabIndex={-1}
              type="button"
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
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
