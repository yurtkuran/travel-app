import "server-only";

import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { z } from "zod";

import { getSqlClient } from "@/db/client";
import {
  hasCapability,
  requireCapability,
  type Actor,
} from "@/features/auth/permissions";
import {
  mediaPolicy,
  MediaValidationError,
  validateMediaUploadMetadata,
} from "@/features/media/policy";
import {
  processImage,
  type ProcessedImage,
} from "@/features/media/server/process-image";
import { getMediaStorage } from "@/features/media/server/storage";

type Transaction = postgres.TransactionSql<Record<string, never>>;

export type VisitPhotoShareStatus =
  "approved" | "pending" | "private" | "rejected";

/** A photo file submitted with a visit, and whether to suggest it publicly. */
export interface NewVisitPhoto {
  contents: Buffer;
  mimeType: string;
  share: boolean;
}

export interface VisitPhoto {
  height: number;
  id: string;
  shareStatus: VisitPhotoShareStatus;
  visitId: string;
  width: number;
}

interface PreparedPhoto {
  displayKey: string;
  id: string;
  processed: ProcessedImage;
  share: boolean;
  thumbnailKey: string;
}

const displayKey = (photoId: string) => `visit-photos/${photoId}/display.webp`;
const thumbnailKeyFor = (storageKey: string) =>
  storageKey.replace(/\/display\.webp$/, "/thumbnail.webp");

/** Where the browser loads a visit photo; the route checks who may see it. */
export const visitPhotoUrl = (
  photoId: string,
  variant: "display" | "thumbnail" = "display",
) => `/visit-photos/${photoId}/${variant}`;

export function assertPhotoCount(count: number) {
  if (count > mediaPolicy.maximumPhotosPerVisit) {
    throw new MediaValidationError(
      `A visit may have at most ${mediaPolicy.maximumPhotosPerVisit} photos`,
    );
  }
}

/** Checks and resizes photos before anything is stored. */
export async function prepareVisitPhotos(
  photos: NewVisitPhoto[],
): Promise<PreparedPhoto[]> {
  assertPhotoCount(photos.length);
  const prepared: PreparedPhoto[] = [];
  for (const photo of photos) {
    validateMediaUploadMetadata({
      size: photo.contents.length,
      type: photo.mimeType,
    });
    const id = randomUUID();
    const key = displayKey(id);
    prepared.push({
      displayKey: key,
      id,
      processed: await processImage(photo.contents),
      share: photo.share,
      thumbnailKey: thumbnailKeyFor(key),
    });
  }
  return prepared;
}

/**
 * Writes prepared photos to storage, runs `save` (which records them), and
 * removes the files again if saving fails.
 */
export async function storeVisitPhotos<T>(
  prepared: PreparedPhoto[],
  save: () => Promise<T>,
): Promise<T> {
  const storage = getMediaStorage();
  const written: string[] = [];
  try {
    for (const photo of prepared) {
      await storage.put(photo.displayKey, photo.processed.display);
      written.push(photo.displayKey);
      await storage.put(photo.thumbnailKey, photo.processed.thumbnail);
      written.push(photo.thumbnailKey);
    }
    return await save();
  } catch (error) {
    await Promise.allSettled(written.map((key) => storage.delete(key)));
    throw error;
  }
}

export async function insertVisitPhotos(
  transaction: Transaction,
  {
    placeId,
    prepared,
    userId,
    visitId,
  }: {
    placeId: string;
    prepared: PreparedPhoto[];
    userId: string;
    visitId: string;
  },
) {
  const [order] = await transaction<{ nextOrder: number }[]>`
    select coalesce(max(display_order), -1) + 1 as "nextOrder"
      from visit_photos where visit_id = ${visitId}
  `;
  let displayOrder = order?.nextOrder ?? 0;
  for (const photo of prepared) {
    await transaction`
      insert into visit_photos (id, visit_id, user_id, place_id, storage_key, width, height, display_order, share_status)
      values (${photo.id}, ${visitId}, ${userId}, ${placeId}, ${photo.displayKey}, ${photo.processed.width}, ${photo.processed.height}, ${displayOrder++}, ${photo.share ? "pending" : "private"})
    `;
  }
}

/** Removes the stored files of photos whose records are already deleted. */
export async function deleteVisitPhotoFiles(storageKeys: string[]) {
  const storage = getMediaStorage();
  await Promise.allSettled(
    storageKeys.flatMap((key) => [
      storage.delete(key),
      storage.delete(thumbnailKeyFor(key)),
    ]),
  );
}

export async function listVisitPhotos(visitIds: string[]) {
  if (!visitIds.length) return [];
  return getSqlClient()<VisitPhoto[]>`
    select id, visit_id as "visitId", width, height, share_status as "shareStatus"
      from visit_photos
     where visit_id in ${getSqlClient()(visitIds)}
     order by display_order, created_at, id
  `;
}

/**
 * A user's own photos of a place for its public page. Approved photos are
 * left out because their public copy already shows in the gallery.
 */
export async function listOwnPlacePhotos(actor: Actor, placeId: string) {
  requireCapability(actor, "visits.manageOwn");
  return getSqlClient()<(VisitPhoto & { visitedOn: string })[]>`
    select photo.id, photo.visit_id as "visitId", photo.width, photo.height,
           photo.share_status as "shareStatus",
           visit.visited_on::text as "visitedOn"
      from visit_photos photo
      join visits visit on visit.id = photo.visit_id
     where photo.user_id = ${actor.id}
       and photo.place_id = ${placeId}
       and photo.share_status <> 'approved'
     order by visit.visited_on desc, photo.display_order, photo.id
  `;
}

/**
 * The stored file for a visit photo, if this viewer may see it: its owner,
 * or an admin while the photo awaits review.
 */
export async function getViewableVisitPhotoKey(
  actor: Actor | null,
  photoId: string,
  variant: "display" | "thumbnail",
) {
  if (!actor || !z.uuid().safeParse(photoId).success) return null;
  const [photo] = await getSqlClient()<
    { shareStatus: VisitPhotoShareStatus; storageKey: string; userId: string }[]
  >`
    select storage_key as "storageKey", user_id as "userId",
           share_status as "shareStatus"
      from visit_photos where id = ${photoId}
  `;
  if (!photo) return null;
  const isOwner = photo.userId === actor.id;
  const isReviewer =
    photo.shareStatus === "pending" &&
    hasCapability(actor.role, "places.manageAny");
  if (!isOwner && !isReviewer) return null;
  return variant === "display"
    ? photo.storageKey
    : thumbnailKeyFor(photo.storageKey);
}

export interface PendingVisitPhoto {
  height: number;
  id: string;
  placeId: string;
  placeName: string;
  placeSlug: string;
  submittedAt: string;
  userName: string;
  visitedOn: string;
  width: number;
}

export async function listPendingVisitPhotos(actor: Actor) {
  requireCapability(actor, "places.manageAny");
  return getSqlClient()<PendingVisitPhoto[]>`
    select photo.id, photo.width, photo.height,
           photo.created_at::text as "submittedAt",
           place.id as "placeId", place.name as "placeName",
           place.slug as "placeSlug",
           visit.visited_on::text as "visitedOn",
           author.name as "userName"
      from visit_photos photo
      join visits visit on visit.id = photo.visit_id
      join places place on place.id = photo.place_id
      join "user" author on author.id = photo.user_id
     where photo.share_status = 'pending'
     order by photo.created_at, photo.id
  `;
}

const approvalSchema = z.object({
  altText: z
    .string()
    .trim()
    .max(500)
    .transform((value) => value || null),
  caption: z
    .string()
    .trim()
    .max(500)
    .transform((value) => value || null),
  isDecorative: z.boolean(),
});

/**
 * Publishes a suggested photo by copying it into the place's gallery. The
 * visit keeps its own copy, so either can later be removed independently.
 */
export async function approveVisitPhoto(
  actor: Actor,
  photoId: string,
  input: z.input<typeof approvalSchema>,
) {
  requireCapability(actor, "places.manageAny");
  const details = approvalSchema.parse(input);
  if (!details.isDecorative && !details.altText) {
    throw new MediaValidationError(
      "Alternative text is required unless the image is decorative",
    );
  }
  if (details.isDecorative && details.altText) {
    throw new MediaValidationError(
      "A decorative image cannot have alternative text",
    );
  }
  const sql = getSqlClient();
  const [photo] = await sql<
    {
      height: number;
      placeId: string;
      storageKey: string;
      userId: string;
      width: number;
    }[]
  >`
    select place_id as "placeId", storage_key as "storageKey",
           user_id as "userId", width, height
      from visit_photos
     where id = ${photoId} and share_status = 'pending'
  `;
  if (!photo) throw new MediaValidationError("Photo suggestion not found");

  const storage = getMediaStorage();
  const mediaId = randomUUID();
  const mediaDisplayKey = `places/${photo.placeId}/${mediaId}/display.webp`;
  const written: string[] = [];
  try {
    await storage.put(mediaDisplayKey, await storage.get(photo.storageKey));
    written.push(mediaDisplayKey);
    await storage.put(
      thumbnailKeyFor(mediaDisplayKey),
      await storage.get(thumbnailKeyFor(photo.storageKey)),
    );
    written.push(thumbnailKeyFor(mediaDisplayKey));
    await sql.begin(async (transaction) => {
      const [place] = await transaction<
        { imageCount: number; nextOrder: number; status: string }[]
      >`
        select place.status,
               (select count(*)::integer from media where place_id = place.id) as "imageCount",
               (select coalesce(max(display_order), -1) + 1 from media where place_id = place.id) as "nextOrder"
          from places place where place.id = ${photo.placeId}
           for update
      `;
      if (!place) throw new MediaValidationError("Place not found");
      if (place.imageCount >= mediaPolicy.maximumImagesPerPlace) {
        throw new MediaValidationError(
          `A place may have at most ${mediaPolicy.maximumImagesPerPlace} images`,
        );
      }
      await transaction`
        insert into media (id, place_id, uploaded_by_user_id, storage_key, mime_type, width, height, caption, alt_text, is_decorative, display_order, status)
        values (${mediaId}, ${photo.placeId}, ${photo.userId}, ${mediaDisplayKey}, 'image/webp', ${photo.width}, ${photo.height}, ${details.caption}, ${details.altText}, ${details.isDecorative}, ${place.nextOrder}, ${place.status === "published" ? "published" : "draft"})
      `;
      const updated = await transaction`
        update visit_photos
           set share_status = 'approved', place_media_id = ${mediaId},
               reviewed_by_user_id = ${actor.id}, reviewed_at = now(),
               updated_at = now()
         where id = ${photoId} and share_status = 'pending'
      `;
      if (!updated.count) {
        throw new MediaValidationError("Photo suggestion not found");
      }
      await transaction`
        insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
        values ('user', ${actor.id}, 'visit_photo.approved', 'visit_photo', ${photoId})
      `;
    });
    return { mediaId, placeId: photo.placeId };
  } catch (error) {
    await Promise.allSettled(written.map((key) => storage.delete(key)));
    throw error;
  }
}

/** Declines a suggestion; the photo stays private to its owner. */
export async function rejectVisitPhoto(actor: Actor, photoId: string) {
  requireCapability(actor, "places.manageAny");
  await getSqlClient().begin(async (transaction) => {
    const updated = await transaction`
      update visit_photos
         set share_status = 'rejected', reviewed_by_user_id = ${actor.id},
             reviewed_at = now(), updated_at = now()
       where id = ${photoId} and share_status = 'pending'
    `;
    if (!updated.count) {
      throw new MediaValidationError("Photo suggestion not found");
    }
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, 'visit_photo.rejected', 'visit_photo', ${photoId})
    `;
  });
}
