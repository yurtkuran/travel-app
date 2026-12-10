"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import type { Actor } from "@/features/auth/permissions";
import { requireCurrentSession } from "@/features/auth/server/session";
import {
  mediaPolicy,
  MediaValidationError,
  validateMediaUploadMetadata,
} from "@/features/media/policy";
import {
  deletePlaceMedia,
  uploadPlaceMedia,
} from "@/features/media/server/media";
import { placeProfileLinks } from "@/features/places/links";
import type { SubmissionActionState } from "@/features/places/submission-action-state";
import { linksFromFormData } from "@/features/places/server/links";
import {
  createPlaceDraft,
  placeDraftSchema,
  PlaceSubmissionError,
  type SubmissionIntent,
  updatePlaceDraft,
} from "@/features/places/server/submissions";

function submissionInput(formData: FormData) {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    addressCity: text("addressCity"),
    addressLine2: text("addressLine2"),
    categoryId: text("categoryId"),
    cityId: text("cityId"),
    description: text("description"),
    links: linksFromFormData(formData),
    mapListing: text("mapListing"),
    name: text("name"),
    officialWebsite: text("officialWebsite"),
    phone: text("phone"),
    postalCode: text("postalCode"),
    recommendedOn: text("recommendedOn"),
    sourceName: text("sourceName"),
    sourceUrl: text("sourceUrl"),
    streetAddress: text("streetAddress"),
    submissionNotes: text("submissionNotes"),
    typeLabel: text("typeLabel"),
    ...Object.fromEntries(placeProfileLinks.map(({ key }) => [key, text(key)])),
  };
}

interface NewImage {
  altText: string;
  contents: Buffer;
  isDecorative: boolean;
  mimeType: string;
}

/**
 * The chosen image files with their alternative text, checked before anything
 * is saved so a bad image never leaves a half-saved submission.
 */
async function newImages(formData: FormData): Promise<NewImage[] | string> {
  const files = formData
    .getAll("images")
    .filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length > mediaPolicy.maximumImagesPerSubmissionSave) {
    return `Add at most ${mediaPolicy.maximumImagesPerSubmissionSave} images at a time`;
  }
  const images: NewImage[] = [];
  for (const [index, file] of files.entries()) {
    const isDecorative = formData.get(`imageDecorative:${index}`) === "on";
    const altText = isDecorative
      ? ""
      : String(formData.get(`imageAlt:${index}`) ?? "").trim();
    try {
      validateMediaUploadMetadata({ size: file.size, type: file.type });
    } catch (error) {
      if (error instanceof MediaValidationError)
        return `${file.name}: ${error.message}`;
      throw error;
    }
    if (!isDecorative && !altText)
      return `${file.name}: describe the image, or mark it decorative`;
    if (altText.length > 500)
      return `${file.name}: alternative text must be 500 characters or fewer`;
    images.push({
      altText,
      contents: Buffer.from(await file.arrayBuffer()),
      isDecorative,
      mimeType: file.type,
    });
  }
  return images;
}

/**
 * Removes the images marked for removal, then adds the new ones. Returns how
 * many changes failed, such as an image the processor could not read.
 */
async function applyImageChanges(
  actor: Actor,
  placeId: string,
  removals: string[],
  images: NewImage[],
) {
  let failed = 0;
  for (const mediaId of removals) {
    try {
      await deletePlaceMedia(actor, placeId, mediaId);
    } catch {
      failed += 1;
    }
  }
  for (const image of images) {
    try {
      await uploadPlaceMedia(actor, placeId, { ...image, caption: "" });
    } catch {
      failed += 1;
    }
  }
  return failed;
}

function validationState(
  previous: SubmissionActionState,
  error: z.ZodError,
): SubmissionActionState {
  const flattened = z.flattenError(error);
  return {
    fieldErrors: Object.fromEntries(
      Object.entries(flattened.fieldErrors).map(([field, messages]) => [
        field,
        Array.isArray(messages) && typeof messages[0] === "string"
          ? messages[0]
          : undefined,
      ]),
    ),
    message: "Review the highlighted fields and try again.",
    revision: previous.revision + 1,
    status: "error",
  };
}

const imageError = (
  previous: SubmissionActionState,
  message: string,
): SubmissionActionState => ({
  fieldErrors: { images: message },
  message: "Review the highlighted fields and try again.",
  revision: previous.revision + 1,
  status: "error",
});

export async function createSubmissionAction(
  previous: SubmissionActionState,
  formData: FormData,
): Promise<SubmissionActionState> {
  const session = await requireCurrentSession("/my/submissions/new");
  const intent: SubmissionIntent =
    formData.get("intent") === "submit" ? "submit" : "draft";
  const input = submissionInput(formData);
  const parsed = placeDraftSchema.safeParse(input);
  if (!parsed.success) return validationState(previous, parsed.error);
  const images = await newImages(formData);
  if (typeof images === "string") return imageError(previous, images);

  let result: Awaited<ReturnType<typeof createPlaceDraft>>;
  try {
    result = await createPlaceDraft(
      session.actor,
      { ...input, links: parsed.data.links },
      intent,
    );
  } catch (error) {
    return {
      fieldErrors:
        error instanceof PlaceSubmissionError && error.field
          ? { [error.field]: error.message }
          : {},
      message:
        error instanceof PlaceSubmissionError
          ? error.message
          : "The place could not be saved. Please try again.",
      revision: previous.revision + 1,
      status: "error",
    };
  }
  const failed = await applyImageChanges(session.actor, result.id, [], images);

  redirect(
    `/my/submissions/${result.id}?created=${result.status === "draft" ? "draft" : "submitted"}${failed ? `&images=${failed}` : ""}`,
  );
}

export async function updateSubmissionAction(
  previous: SubmissionActionState,
  formData: FormData,
): Promise<SubmissionActionState> {
  const submissionId = String(formData.get("submissionId") ?? "");
  const session = await requireCurrentSession(
    `/my/submissions/${encodeURIComponent(submissionId)}?edit=true`,
  );
  if (!z.uuid().safeParse(submissionId).success) {
    return {
      fieldErrors: {},
      message: "The draft could not be found.",
      revision: previous.revision + 1,
      status: "error",
    };
  }
  const intent: SubmissionIntent =
    formData.get("intent") === "submit" ? "submit" : "draft";
  const input = submissionInput(formData);
  const parsed = placeDraftSchema.safeParse(input);
  if (!parsed.success) return validationState(previous, parsed.error);
  const images = await newImages(formData);
  if (typeof images === "string") return imageError(previous, images);
  const removals = formData
    .getAll("removeImage")
    .map(String)
    .filter((id) => z.uuid().safeParse(id).success);

  let result: Awaited<ReturnType<typeof updatePlaceDraft>>;
  try {
    result = await updatePlaceDraft(
      session.actor,
      submissionId,
      { ...input, links: parsed.data.links },
      intent,
    );
  } catch (error) {
    return {
      fieldErrors:
        error instanceof PlaceSubmissionError && error.field
          ? { [error.field]: error.message }
          : {},
      message:
        error instanceof PlaceSubmissionError
          ? error.message
          : "The draft could not be saved. Please try again.",
      revision: previous.revision + 1,
      status: "error",
    };
  }
  const failed = await applyImageChanges(
    session.actor,
    result.id,
    removals,
    images,
  );

  redirect(
    `/my/submissions/${result.id}?updated=${result.status === "draft" ? "draft" : result.wasPending ? "pending" : "submitted"}${failed ? `&images=${failed}` : ""}`,
  );
}
