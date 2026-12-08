"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ZodError } from "zod";

import { requireCurrentSession } from "@/features/auth/server/session";
import { MediaValidationError } from "@/features/media/policy";
import {
  createVisit,
  deleteVisit,
  updateVisit,
} from "@/features/visits/server/visits";

function ratings(formData: FormData) {
  return Object.fromEntries(
    [...formData.entries()]
      .filter(([key, value]) => key.startsWith("rating:") && value)
      .map(([key, value]) => [key.slice(7), String(value)]),
  );
}

/** The chosen photo files, each with its "suggest publicly" checkbox. */
async function newPhotos(formData: FormData) {
  const files = formData
    .getAll("photos")
    .filter((value): value is File => value instanceof File && value.size > 0);
  return Promise.all(
    files.map(async (file, index) => ({
      contents: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type,
      share: formData.get(`sharePhoto:${index}`) === "on",
    })),
  );
}

/** Runs a visit change, sending photo problems back as a message. */
async function withPhotoErrors(path: string, change: () => Promise<unknown>) {
  try {
    await change();
  } catch (error) {
    if (error instanceof MediaValidationError || error instanceof ZodError) {
      redirect(`${path}?photos=invalid`);
    }
    throw error;
  }
}

export async function createVisitAction(formData: FormData) {
  const placeId = String(formData.get("placeId") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const session = await requireCurrentSession(
    `/places/${placeId}/${slug}/visits`,
  );
  const photos = await newPhotos(formData);
  await withPhotoErrors(`/places/${placeId}/${slug}/visits`, () =>
    createVisit(
      session.actor,
      placeId,
      {
        notes: String(formData.get("notes") ?? ""),
        overallRating: String(formData.get("overallRating") ?? ""),
        ratings: ratings(formData),
        visitedOn: String(formData.get("visitedOn") ?? ""),
      },
      photos,
    ),
  );
  revalidatePath("/my/visits");
  revalidatePath(`/places/${placeId}/${slug}`);
  redirect(`/places/${placeId}/${slug}/visits?created=true`);
}

export async function deleteVisitAction(formData: FormData) {
  const placeId = String(formData.get("placeId") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const session = await requireCurrentSession(
    `/places/${placeId}/${slug}/visits`,
  );
  await deleteVisit(session.actor, String(formData.get("visitId") ?? ""));
  revalidatePath("/my/visits");
  revalidatePath(`/places/${placeId}/${slug}`);
  redirect(`/places/${placeId}/${slug}/visits?deleted=true`);
}

export async function updateVisitAction(formData: FormData) {
  const placeId = String(formData.get("placeId") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const session = await requireCurrentSession(
    `/places/${placeId}/${slug}/visits`,
  );
  const add = await newPhotos(formData);
  // Each existing photo's form sends its id, plus checkboxes to remove it or
  // to suggest it for the public gallery.
  const existing = formData.getAll("photoId").map(String);
  await withPhotoErrors(`/places/${placeId}/${slug}/visits`, () =>
    updateVisit(
      session.actor,
      String(formData.get("visitId") ?? ""),
      {
        notes: String(formData.get("notes") ?? ""),
        overallRating: String(formData.get("overallRating") ?? ""),
        ratings: ratings(formData),
        visitedOn: String(formData.get("visitedOn") ?? ""),
      },
      {
        add,
        remove: existing.filter(
          (id) => formData.get(`removePhoto:${id}`) === "on",
        ),
        share: Object.fromEntries(
          existing.map((id) => [
            id,
            formData.get(`shareExisting:${id}`) === "on",
          ]),
        ),
      },
    ),
  );
  revalidatePath("/my/visits");
  revalidatePath(`/places/${placeId}/${slug}`);
  redirect(`/places/${placeId}/${slug}/visits?updated=true`);
}
