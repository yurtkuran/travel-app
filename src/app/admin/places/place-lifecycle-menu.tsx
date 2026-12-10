"use client";

import { useRef, useState } from "react";

import { ActionMenu, type ActionMenuItem } from "@/components/ui/action-menu";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import type { PlaceDeletionCheck } from "@/features/places/server/lifecycle";

import { archivePlaceAction, deletePlaceAction } from "./actions";

type Dialog = "archive" | "blocked" | "delete" | "restore";

const count = (value: number, one: string, many = `${one}s`) =>
  `${value} ${value === 1 ? one : many}`;

/** Lists items as "a, b, and c". */
const list = (items: string[]) =>
  items.length < 3
    ? items.join(" and ")
    : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;

/**
 * Archive or restore a place, and delete it when nothing but the admin's own
 * records depend on it. When deleting is not allowed, the menu explains why
 * and offers to archive instead.
 */
export function PlaceLifecycleMenu({
  deletion,
  placeId,
  placeName,
  status,
}: {
  deletion: PlaceDeletionCheck;
  placeId: string;
  placeName: string;
  status: string;
}) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const archived = status === "archived";
  const canDelete = deletion.blockers.length === 0;

  const closeDialog = () => {
    setDialog(null);
    wrapperRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };

  const items: ActionMenuItem[] = [
    archived
      ? { label: "Restore place", onSelect: () => setDialog("restore") }
      : { label: "Archive place", onSelect: () => setDialog("archive") },
  ];
  if (canDelete || !archived) {
    items.push({
      label: "Delete place",
      onSelect: () => setDialog(canDelete ? "delete" : "blocked"),
      tone: "danger",
    });
  }

  const { businessCards, images, visits } = deletion.removes;
  const removed = [
    images ? count(images, "image") : null,
    "its links and private source",
    visits ? `your ${count(visits, "private visit")}` : null,
    businessCards ? `your ${count(businessCards, "business card")}` : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <div className="place-lifecycle-menu" ref={wrapperRef}>
      <ActionMenu items={items} label={`More actions for ${placeName}`} />
      <FormConfirmationDialog
        action={archivePlaceAction}
        confirmLabel="Archive place"
        description="Archiving hides the place from the public and from the Places list. Its reviews, visits, and other history are kept, and you can restore it later."
        eyebrow="Archive place"
        fields={{ intent: "archive", placeId }}
        onClose={closeDialog}
        open={dialog === "archive"}
        title={`Archive ${placeName}?`}
        variant="secondary"
      />
      <FormConfirmationDialog
        action={archivePlaceAction}
        confirmLabel="Restore place"
        description="The place comes back as unpublished. Publish it again when it is ready."
        eyebrow="Restore place"
        fields={{ intent: "restore", placeId }}
        onClose={closeDialog}
        open={dialog === "restore"}
        title={`Restore ${placeName}?`}
        variant="secondary"
      />
      <FormConfirmationDialog
        action={deletePlaceAction}
        confirmLabel="Delete permanently"
        description={`This permanently deletes ${placeName} with ${list(removed)}. It cannot be undone.`}
        eyebrow="Delete place"
        fields={{ placeId }}
        onClose={closeDialog}
        open={dialog === "delete"}
        title={`Delete ${placeName}?`}
      />
      <FormConfirmationDialog
        action={archivePlaceAction}
        confirmLabel="Archive instead"
        description={`${placeName} can't be deleted because ${list(deletion.blockers)}. Archive it instead to hide it and keep its history.`}
        eyebrow="Delete place"
        fields={{ intent: "archive", placeId }}
        onClose={closeDialog}
        open={dialog === "blocked"}
        title="This place can't be deleted"
        variant="secondary"
      />
    </div>
  );
}
