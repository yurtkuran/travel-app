import { afterAll, beforeAll, describe, expect, test } from "vitest";
import sharp from "sharp";

import { getSqlClient } from "@/db/client";
import type { Actor } from "@/features/auth/permissions";
import { addBusinessCards } from "@/features/business-cards/server/cards";
import {
  isPublishedMediaKey,
  uploadPlaceMedia,
} from "@/features/media/server/media";
import { getMediaStorage } from "@/features/media/server/storage";
import {
  checkPlaceDeletion,
  deletePlace,
  PlaceDeletionBlockedError,
  setPlaceArchived,
} from "@/features/places/server/lifecycle";
import {
  createCanonicalPlace,
  listManagedPlaces,
  setPlacePublication,
} from "@/features/places/server/management";
import { getPublishedPlace } from "@/features/places/server/moderation";
import { createVisit } from "@/features/visits/server/visits";

import {
  createTestCity,
  createTestPlace,
  createTestUser,
  seededTaxonomy,
} from "../factories/database";

const sql = getSqlClient();
let admin: Actor;
let other: Actor;
let cityId: string;
const placeIds: string[] = [];

async function image() {
  return sharp({
    create: {
      background: { alpha: 1, b: 90, g: 140, r: 60 },
      channels: 4,
      height: 300,
      width: 400,
    },
  })
    .png()
    .toBuffer();
}

async function unpublishedPlace(name: string) {
  const { id } = await createCanonicalPlace(
    admin,
    {
      addressCity: "",
      addressLine2: "",
      categoryId: seededTaxonomy.categories.restaurant,
      cityId,
      description: "",
      name,
      officialWebsite: "https://example.com",
      phone: "",
      postalCode: "",
      streetAddress: "",
      typeLabel: "",
    },
    { publish: false },
  );
  placeIds.push(id);
  return id;
}

const visit = { notes: "", overallRating: 4, visitedOn: "2005-06-01" };

describe("deleting and archiving places", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Lifecycle Admin");
    const otherUser = await createTestUser(sql, "Lifecycle Visitor");
    admin = { id: adminUser.id, role: "admin" };
    other = { id: otherUser.id, role: "user" };
    cityId = (await createTestCity(sql)).id;
  });

  afterAll(async () => {
    if (placeIds.length) {
      await sql`delete from visits where place_id in ${sql(placeIds)}`;
      await sql`delete from places where id in ${sql(placeIds)}`;
      await sql`delete from audit_events where target_id in ${sql(placeIds)}`;
    }
    await sql`delete from cities where id = ${cityId}`;
    await sql`delete from "user" where id in ${sql([admin.id, other.id])}`;
    await sql.end();
  });

  test("deletes an unused place with the admin's own records and files", async () => {
    const placeId = await unpublishedPlace("Lifecycle Deletable");
    await createVisit(admin, placeId, visit);
    await addBusinessCards(admin, placeId, [
      { contents: await image(), mimeType: "image/png" },
    ]);
    await uploadPlaceMedia(admin, placeId, {
      altText: "A dining room",
      caption: "",
      contents: await image(),
      isDecorative: false,
      mimeType: "image/png",
    });

    expect(await checkPlaceDeletion(admin, placeId)).toEqual({
      blockers: [],
      removes: { businessCards: 1, images: 1, visits: 1 },
    });
    const keys = (
      await sql<{ key: string }[]>`
        select storage_key as key from media where place_id = ${placeId}
        union all
        select storage_key from business_cards where place_id = ${placeId}
      `
    ).map(({ key }) => key);

    await deletePlace(admin, placeId);
    expect(await sql`select id from places where id = ${placeId}`).toHaveLength(
      0,
    );
    const storage = getMediaStorage();
    for (const key of keys) {
      expect(await storage.exists(key)).toBe(false);
      expect(
        await storage.exists(key.replace("display.webp", "thumbnail.webp")),
      ).toBe(false);
    }
    const [audit] = await sql<{ metadata: { name: string } }[]>`
      select metadata from audit_events
       where action = 'place.deleted' and target_id = ${placeId}
    `;
    expect(audit?.metadata).toEqual({ name: "Lifecycle Deletable" });
    await expect(deletePlace(other, placeId)).rejects.toThrow();
  });

  test("keeps places that are published or that others have used", async () => {
    const published = await createTestPlace(sql, {
      cityId,
      createdByUserId: admin.id,
    });
    placeIds.push(published.id);
    expect((await checkPlaceDeletion(admin, published.id))?.blockers).toEqual([
      "it is still published (unpublish it first)",
    ]);

    await createVisit(other, published.id, visit);
    await setPlacePublication(admin, published.id, false);
    expect((await checkPlaceDeletion(admin, published.id))?.blockers).toEqual([
      "other people have recorded 1 visit",
    ]);
    await expect(deletePlace(admin, published.id)).rejects.toBeInstanceOf(
      PlaceDeletionBlockedError,
    );
    expect(
      await sql`select id from places where id = ${published.id}`,
    ).toHaveLength(1);
  });

  test("archives a place out of view and restores it as unpublished", async () => {
    const place = await createTestPlace(sql, {
      cityId,
      createdByUserId: admin.id,
    });
    placeIds.push(place.id);
    const listed = async (status: "all" | "archived") =>
      (await listManagedPlaces(admin, { pageSize: 100, status })).items.map(
        ({ id }) => id,
      );

    await setPlaceArchived(admin, place.id, true);
    expect(await getPublishedPlace(place.id)).toBeNull();
    expect(await listed("all")).not.toContain(place.id);
    expect(await listed("archived")).toContain(place.id);
    await expect(setPlaceArchived(admin, place.id, true)).rejects.toThrow(
      "Place is no longer in the expected state",
    );
    await expect(setPlacePublication(admin, place.id, true)).rejects.toThrow();

    await setPlaceArchived(admin, place.id, false);
    const [stored] = await sql<{ archivedAt: Date | null; status: string }[]>`
      select status, archived_at as "archivedAt" from places where id = ${place.id}
    `;
    expect(stored).toEqual({ archivedAt: null, status: "unpublished" });
    expect(await listed("all")).toContain(place.id);
    await expect(setPlaceArchived(other, place.id, true)).rejects.toThrow();
  });

  test("publishes images added while the place was unpublished", async () => {
    const placeId = await unpublishedPlace("Lifecycle Draft Images");
    await uploadPlaceMedia(admin, placeId, {
      altText: "A tasting room",
      caption: "",
      contents: await image(),
      isDecorative: false,
      mimeType: "image/png",
    });
    const [media] = await sql<{ key: string; status: string }[]>`
      select storage_key as key, status from media where place_id = ${placeId}
    `;
    expect(media?.status).toBe("draft");

    await setPlacePublication(admin, placeId, true);
    expect(await isPublishedMediaKey(media!.key)).toBe(true);
    expect(
      await isPublishedMediaKey(
        media!.key.replace("display.webp", "thumbnail.webp"),
      ),
    ).toBe(true);
  });
});
