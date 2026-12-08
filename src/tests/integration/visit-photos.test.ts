import { afterAll, beforeAll, describe, expect, test } from "vitest";
import sharp from "sharp";

import { getSqlClient } from "@/db/client";
import type { Actor } from "@/features/auth/permissions";
import { mediaPolicy, MediaValidationError } from "@/features/media/policy";
import {
  deletePlaceMedia,
  listPlaceMedia,
} from "@/features/media/server/media";
import { getMediaStorage } from "@/features/media/server/storage";
import {
  approveVisitPhoto,
  getViewableVisitPhotoKey,
  listOwnPlacePhotos,
  listPendingVisitPhotos,
  rejectVisitPhoto,
  type NewVisitPhoto,
} from "@/features/visits/server/photos";
import {
  createVisit,
  deleteVisit,
  listOwnVisits,
  updateVisit,
} from "@/features/visits/server/visits";

import {
  createTestCity,
  createTestPlace,
  createTestUser,
} from "../factories/database";

const sql = getSqlClient();
let admin: Actor;
let cityId: string;
let other: Actor;
let owner: Actor;
let placeId: string;

const visitInput = {
  notes: "",
  overallRating: 4,
  visitedOn: "2026-05-01",
};

async function photo(share = false, red = 120): Promise<NewVisitPhoto> {
  return {
    contents: await sharp({
      create: {
        background: { alpha: 1, b: 60, g: 90, r: red },
        channels: 4,
        height: 300,
        width: 400,
      },
    })
      .png()
      .toBuffer(),
    mimeType: "image/png",
    share,
  };
}

async function storedKeys(visitId: string) {
  const rows = await sql<{ storageKey: string }[]>`
    select storage_key as "storageKey" from visit_photos where visit_id = ${visitId}
  `;
  return rows.map(({ storageKey }) => storageKey);
}

describe("visit photos", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Photo Admin");
    const ownerUser = await createTestUser(sql, "Photo Owner");
    const otherUser = await createTestUser(sql, "Photo Stranger");
    const city = await createTestCity(sql);
    const place = await createTestPlace(sql, {
      cityId: city.id,
      createdByUserId: adminUser.id,
    });
    admin = { id: adminUser.id, role: "admin" };
    owner = { id: ownerUser.id, role: "user" };
    other = { id: otherUser.id, role: "user" };
    cityId = city.id;
    placeId = place.id;
  });

  afterAll(async () => {
    for (const visit of await listOwnVisits(owner, placeId)) {
      await deleteVisit(owner, visit.id);
    }
    for (const item of await listPlaceMedia(placeId, "all")) {
      await deletePlaceMedia(admin, placeId, item.id);
    }
    await sql`delete from audit_events where target_type in ('media', 'visit_photo')`;
    await sql`delete from places where id = ${placeId}`;
    await sql`delete from cities where id = ${cityId}`;
    await sql`delete from "user" where id in ${sql([admin.id, owner.id, other.id])}`;
    await sql.end();
  });

  test("stores photos with a visit and keeps them private by default", async () => {
    const visit = await createVisit(owner, placeId, visitInput, [
      await photo(false),
      await photo(true),
    ]);
    const [listed] = await listOwnVisits(owner, placeId);
    expect(listed?.photos.map(({ shareStatus }) => shareStatus)).toEqual([
      "private",
      "pending",
    ]);
    const storage = getMediaStorage();
    for (const key of await storedKeys(visit.id)) {
      expect(await storage.exists(key)).toBe(true);
    }
    expect(await listOwnPlacePhotos(owner, placeId)).toHaveLength(2);
    expect(await listOwnPlacePhotos(other, placeId)).toHaveLength(0);
  });

  test("limits the number of photos on a visit", async () => {
    const tooMany = await Promise.all(
      Array.from({ length: mediaPolicy.maximumPhotosPerVisit + 1 }, () =>
        photo(),
      ),
    );
    await expect(
      createVisit(owner, placeId, visitInput, tooMany),
    ).rejects.toBeInstanceOf(MediaValidationError);

    const [visit] = await listOwnVisits(owner, placeId);
    const room = mediaPolicy.maximumPhotosPerVisit - visit!.photos.length;
    await expect(
      updateVisit(owner, visit!.id, visitInput, {
        add: await Promise.all(Array.from({ length: room + 1 }, () => photo())),
      }),
    ).rejects.toThrow(
      `A visit may have at most ${mediaPolicy.maximumPhotosPerVisit} photos`,
    );
    expect((await listOwnVisits(owner, placeId))[0]?.photos).toHaveLength(2);
  });

  test("shows a photo only to its owner, or to admins while pending", async () => {
    const [visit] = await listOwnVisits(owner, placeId);
    const [privatePhoto, pendingPhoto] = visit!.photos;
    expect(
      await getViewableVisitPhotoKey(owner, privatePhoto!.id, "display"),
    ).toMatch(/^visit-photos\/.+\/display\.webp$/);
    expect(
      await getViewableVisitPhotoKey(owner, privatePhoto!.id, "thumbnail"),
    ).toMatch(/thumbnail\.webp$/);
    expect(
      await getViewableVisitPhotoKey(other, privatePhoto!.id, "display"),
    ).toBeNull();
    expect(
      await getViewableVisitPhotoKey(null, privatePhoto!.id, "display"),
    ).toBeNull();
    expect(
      await getViewableVisitPhotoKey(admin, privatePhoto!.id, "display"),
    ).toBeNull();
    expect(
      await getViewableVisitPhotoKey(admin, pendingPhoto!.id, "display"),
    ).not.toBeNull();
    expect(
      await getViewableVisitPhotoKey(owner, "not-a-uuid", "display"),
    ).toBeNull();
  });

  test("lets the owner suggest, withdraw, add, and remove photos", async () => {
    const [visit] = await listOwnVisits(owner, placeId);
    const [first, second] = visit!.photos;
    const removedKey = (await storedKeys(visit!.id))[1]!;
    await updateVisit(owner, visit!.id, visitInput, {
      add: [await photo(true, 200)],
      remove: [second!.id],
      share: { [first!.id]: true },
    });
    const [updated] = await listOwnVisits(owner, placeId);
    expect(updated?.photos.map(({ shareStatus }) => shareStatus)).toEqual([
      "pending",
      "pending",
    ]);
    expect(await getMediaStorage().exists(removedKey)).toBe(false);
    await expect(
      updateVisit(other, visit!.id, visitInput, { remove: [first!.id] }),
    ).rejects.toThrow("Visit not found");
  });

  test("approves a suggestion into the place gallery and rejects another", async () => {
    await expect(listPendingVisitPhotos(owner)).rejects.toThrow();
    const pending = (await listPendingVisitPhotos(admin)).filter(
      ({ placeId: id }) => id === placeId,
    );
    expect(pending).toHaveLength(2);
    const [toApprove, toReject] = pending;

    await expect(
      approveVisitPhoto(admin, toApprove!.id, {
        altText: "",
        caption: "",
        isDecorative: false,
      }),
    ).rejects.toThrow("Alternative text is required");
    await expect(
      approveVisitPhoto(owner, toApprove!.id, {
        altText: "Not allowed",
        caption: "",
        isDecorative: false,
      }),
    ).rejects.toThrow();

    const { mediaId } = await approveVisitPhoto(admin, toApprove!.id, {
      altText: "A visitor's view of the terrace",
      caption: "From a visit",
      isDecorative: false,
    });
    const media = await listPlaceMedia(placeId, "all");
    expect(media.find(({ id }) => id === mediaId)).toMatchObject({
      altText: "A visitor's view of the terrace",
      caption: "From a visit",
    });
    await rejectVisitPhoto(admin, toReject!.id);
    await expect(rejectVisitPhoto(admin, toReject!.id)).rejects.toThrow(
      "Photo suggestion not found",
    );

    const [visit] = await listOwnVisits(owner, placeId);
    expect(visit?.photos.map(({ shareStatus }) => shareStatus).sort()).toEqual([
      "approved",
      "rejected",
    ]);
    // The approved photo shows publicly, so the owner's private list skips it.
    expect(await listOwnPlacePhotos(owner, placeId)).toHaveLength(1);
    // Decisions are final: the owner can no longer withdraw or re-suggest.
    await updateVisit(owner, visit!.id, visitInput, {
      share: Object.fromEntries(visit!.photos.map(({ id }) => [id, false])),
    });
    expect(
      (await listOwnVisits(owner, placeId))[0]?.photos
        .map(({ shareStatus }) => shareStatus)
        .sort(),
    ).toEqual(["approved", "rejected"]);
  });

  test("deleting a visit removes its photo files but keeps the public copy", async () => {
    const [visit] = await listOwnVisits(owner, placeId);
    const keys = await storedKeys(visit!.id);
    await deleteVisit(owner, visit!.id);
    const storage = getMediaStorage();
    for (const key of keys) expect(await storage.exists(key)).toBe(false);
    expect(await listPlaceMedia(placeId, "all")).toHaveLength(1);
  });
});
