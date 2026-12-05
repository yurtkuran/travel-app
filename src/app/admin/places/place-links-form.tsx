"use client";

import { useUnsavedChanges } from "@/components/forms/use-unsaved-changes";
import type {
  LinkLabelOption,
  PlaceLinkDisplay,
} from "@/features/places/links";
import { PlaceLinksField } from "@/features/places/place-links-field";

import { updatePlaceLinksAction } from "./actions";

/** The admin "Place Links" card, saved separately from the place details. */
export function PlaceLinksForm({
  labels,
  links,
  placeId,
}: {
  labels: LinkLabelOption[];
  links: PlaceLinkDisplay[];
  placeId: string;
}) {
  const { formProps, markDirty } = useUnsavedChanges();

  return (
    <form
      action={updatePlaceLinksAction}
      className="place-links-form"
      {...formProps}
    >
      <input name="placeId" type="hidden" value={placeId} />
      <PlaceLinksField
        actions={
          <div className="taxonomy-form__actions">
            <button className="button-primary button-save" type="submit">
              Save
            </button>
          </div>
        }
        customLabelNote="The label is added to the list for future links when you save."
        initialLinks={links}
        labels={labels}
        onChange={markDirty}
        variant="card"
      />
    </form>
  );
}
