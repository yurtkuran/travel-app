import { afterAll, beforeAll, describe, expect, test } from "vitest";
import sharp from "sharp";

import { getSqlClient } from "@/db/client";
import type { Actor } from "@/features/auth/permissions";
import {
  addBusinessCards,
  deleteBusinessCard,
  getViewableBusinessCardKey,
  listOwnBusinessCards,
  listOwnPlaceBusinessCards,
  moveBusinessCard,
  type NewBusinessCard,
} from "@/features/business-cards/server/cards";
import { mediaPolicy, MediaValidationError } from "@/features/media/policy";
import { getMediaStorage } from "@/features/media/server/storage";

import {
  createTestCity,
  createTestPlace,
  createTestUser,
} from "../factories/database";

const sql = getSqlClient();
let admin: Actor;
let cityId: string;
let draftPlaceId: string;
let other: Actor;
let owner: Actor;
let placeId: string;

/** A card-shaped image; portrait when `portrait` is set. */
async function card(portrait = false): Promise<NewBusinessCard> {
  return {
    contents: await sharp({
      create: {
        background: { alpha: 1, b: 200, g: 180, r: 90 },
        channels: 4,
        height: portrait ? 700 : 400,
        width: portrait ? 400 : 700,
      },
    })
      .png()
      .toBuffer(),
    mimeType: "image/png",
  };
}

async function storedKeys(userId: string) {
  const rows = await sql<{ storageKey: string }[]>`
    select storage_key as "storageKey" from business_cards where user_id = ${userId}
  `;
  return rows.map(({ storageKey }) => storageKey);
}

describe("business cards", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Card Admin");
    const ownerUser = await createTestUser(sql, "Card Owner");
    const otherUser = await createTestUser(sql, "Card Stranger");
    const city = await createTestCity(sql);
    const place = await createTestPlace(sql, {
      cityId: city.id,
      createdByUserId: adminUser.id,
    });
    const draft = await createTestPlace(sql, {
      cityId: city.id,
      createdByUserId: adminUser.id,
    });
    await sql`update places set status = 'draft' where id = ${draft.id}`;
    admin = { id: adminUser.id, role: "admin" };
    owner = { id: ownerUser.id, role: "user" };
    other = { id: otherUser.id, role: "user" };
    cityId = city.id;
    placeId = place.id;
    draftPlaceId = draft.id;
  });

  afterAll(async () => {
    for (const actor of [admin, owner, other]) {
      for (const place of await listOwnBusinessCards(actor)) {
        for (const { id } of place.cards) await deleteBusinessCard(actor, id);
      }
    }
    await sql`delete from places where id in ${sql([placeId, draftPlaceId])}`;
    await sql`delete from cities where id = ${cityId}`;
    await sql`delete from "user" where id in ${sql([admin.id, owner.id, other.id])}`;
    await sql.end();
  });

  test("saves cards whole and keeps them private to their owner", async () => {
    await addBusinessCards(owner, placeId, [await card(), await card(true)]);
    const cards = await listOwnPlaceBusinessCards(owner, placeId);
    expect(cards.map(({ height, width }) => width > height)).toEqual([
      true,
      false,
    ]);
    const storage = getMediaStorage();
    for (const key of await storedKeys(owner.id)) {
      expect(await storage.exists(key)).toBe(true);
      // The thumbnail keeps the card's shape instead of a square crop.
      const thumbnail = await sharp(
        await storage.get(key.replace("display", "thumbnail")),
      ).metadata();
      expect(thumbnail.width).not.toBe(thumbnail.height);
    }

    const [first] = cards;
    expect(
      await getViewableBusinessCardKey(owner, first!.id, "display"),
    ).toMatch(/^business-cards\/.+\/display\.webp$/);
    expect(
      await getViewableBusinessCardKey(owner, first!.id, "thumbnail"),
    ).toMatch(/thumbnail\.webp$/);
    for (const viewer of [other, admin, null]) {
      expect(
        await getViewableBusinessCardKey(viewer, first!.id, "display"),
      ).toBeNull();
    }
    expect(await listOwnPlaceBusinessCards(other, placeId)).toHaveLength(0);
    await expect(deleteBusinessCard(other, first!.id)).rejects.toThrow(
      "Card not found",
    );
    await expect(moveBusinessCard(other, first!.id, "later")).rejects.toThrow(
      "Card not found",
    );
  });

  test("limits the number of cards per place", async () => {
    const room =
      mediaPolicy.maximumBusinessCardsPerPlace -
      (await listOwnPlaceBusinessCards(owner, placeId)).length;
    const keysBefore = await storedKeys(owner.id);
    await expect(
      addBusinessCards(
        owner,
        placeId,
        await Promise.all(Array.from({ length: room + 1 }, () => card())),
      ),
    ).rejects.toBeInstanceOf(MediaValidationError);
    // Nothing from the rejected upload is left behind.
    expect(await storedKeys(owner.id)).toEqual(keysBefore);
  });

  test("reorders cards one step at a time", async () => {
    const [front, back] = await listOwnPlaceBusinessCards(owner, placeId);
    await moveBusinessCard(owner, back!.id, "earlier");
    expect(
      (await listOwnPlaceBusinessCards(owner, placeId)).map(({ id }) => id),
    ).toEqual([back!.id, front!.id]);
    // Moving past either end leaves the order unchanged.
    await moveBusinessCard(owner, back!.id, "earlier");
    await moveBusinessCard(owner, front!.id, "later");
    expect(
      (await listOwnPlaceBusinessCards(owner, placeId)).map(({ id }) => id),
    ).toEqual([back!.id, front!.id]);
  });

  test("only admins can add cards to an unpublished place", async () => {
    await expect(
      addBusinessCards(owner, draftPlaceId, [await card()]),
    ).rejects.toThrow("Place not found");
    await addBusinessCards(admin, draftPlaceId, [await card()]);
    expect(await listOwnPlaceBusinessCards(admin, draftPlaceId)).toHaveLength(
      1,
    );
  });

  test("lists all cards by place and deletes their files", async () => {
    const [place] = await listOwnBusinessCards(owner);
    expect(place).toMatchObject({ placeId });
    expect(place?.cards).toHaveLength(2);

    const keys = await storedKeys(owner.id);
    for (const { id } of place!.cards) await deleteBusinessCard(owner, id);
    const storage = getMediaStorage();
    for (const key of keys) {
      expect(await storage.exists(key)).toBe(false);
      expect(await storage.exists(key.replace("display", "thumbnail"))).toBe(
        false,
      );
    }
    expect(await listOwnBusinessCards(owner)).toEqual([]);
  });
});
