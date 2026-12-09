"use client";

import { useRef, useState } from "react";

import { ActionMenu } from "@/components/ui/action-menu";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";

import { deleteBusinessCardAction } from "./actions";

/**
 * The card's "more" menu, matching the place image cards, so the card shows
 * only the reorder buttons. Removing a card asks for confirmation first.
 */
export function BusinessCardMenu({
  cardId,
  name,
  placeId,
  slug,
}: {
  cardId: string;
  /** How the card is referred to, such as "card 2". */
  name: string;
  placeId: string;
  slug: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Focus goes back to the menu button once the dialog closes.
  const closeDialog = () => {
    setOpen(false);
    wrapperRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  return (
    <div className="media-card__menu" ref={wrapperRef}>
      <ActionMenu
        items={[
          {
            label: "Remove card",
            onSelect: () => setOpen(true),
            tone: "danger",
          },
        ]}
        label={`More actions for ${name}`}
      />
      <FormConfirmationDialog
        action={deleteBusinessCardAction}
        confirmLabel="Remove card"
        description="This permanently deletes the card image."
        fields={{ cardId, placeId, slug }}
        onClose={closeDialog}
        open={open}
        title={`Remove ${name}?`}
      />
    </div>
  );
}
