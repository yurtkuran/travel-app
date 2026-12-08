import "server-only";

import { randomUUID } from "node:crypto";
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

/** An image file of a business card, as uploaded. */
export interface NewBusinessCard {
  contents: Buffer;
  mimeType: string;
}

export interface BusinessCard {
  height: number;
  id: string;
  width: number;
}

export interface BusinessCardPlace {
  cards: BusinessCard[];
  cityLabel: string;
  placeId: string;
  placeName: string;
  placeSlug: string;
}

const displayKey = (cardId: string) => `business-cards/${cardId}/display.webp`;
const thumbnailKeyFor = (storageKey: string) =>
  storageKey.replace(/\/display\.webp$/, "/thumbnail.webp");

/** Where the browser loads a card; the route checks that it is the owner's. */
export const businessCardUrl = (
  cardId: string,
  variant: "display" | "thumbnail" = "display",
) => `/business-cards/${cardId}/${variant}`;

const isUuid = (value: string) => z.uuid().safeParse(value).success;

/** The viewer's cards for one place, in their chosen order. */
export async function listOwnPlaceBusinessCards(actor: Actor, placeId: string) {
  requireCapability(actor, "visits.manageOwn");
  if (!isUuid(placeId)) return [];
  return getSqlClient()<BusinessCard[]>`
    select id, width, height
      from business_cards
     where user_id = ${actor.id} and place_id = ${placeId}
     order by display_order, created_at, id
  `;
}

/** All of the viewer's cards, grouped by place and sorted by city. */
export async function listOwnBusinessCards(
  actor: Actor,
): Promise<BusinessCardPlace[]> {
  requireCapability(actor, "visits.manageOwn");
  const rows = await getSqlClient()<
    (BusinessCard & Omit<BusinessCardPlace, "cards">)[]
  >`
    select card.id, card.width, card.height,
           place.id as "placeId", place.name as "placeName",
           place.slug as "placeSlug",
           concat_ws(', ', city.name, city.region, city.country) as "cityLabel"
      from business_cards card
      join places place on place.id = card.place_id
      join cities city on city.id = place.city_id
     where card.user_id = ${actor.id}
     order by city.name, city.country, lower(place.name), place.id,
              card.display_order, card.created_at, card.id
  `;
  const places = new Map<string, BusinessCardPlace>();
  for (const { height, id, width, ...place } of rows) {
    const entry = places.get(place.placeId) ?? { ...place, cards: [] };
    entry.cards.push({ height, id, width });
    places.set(place.placeId, entry);
  }
  return [...places.values()];
}

/**
 * The stored file for a card, but only for its owner: cards often name real
 * people, so not even admins can open someone else's.
 */
export async function getViewableBusinessCardKey(
  actor: Actor | null,
  cardId: string,
  variant: "display" | "thumbnail",
) {
  if (!actor || !isUuid(cardId)) return null;
  const [card] = await getSqlClient()<{ storageKey: string }[]>`
    select storage_key as "storageKey"
      from business_cards
     where id = ${cardId} and user_id = ${actor.id}
  `;
  if (!card) return null;
  return variant === "display"
    ? card.storageKey
    : thumbnailKeyFor(card.storageKey);
}

/**
 * Adds cards to the end of the viewer's cards for a place. Anyone signed in
 * can keep cards for a published place; admins can also add them to places
 * that are not published yet, such as imported drafts.
 */
export async function addBusinessCards(
  actor: Actor,
  placeId: string,
  cards: NewBusinessCard[],
) {
  requireCapability(actor, "visits.manageOwn");
  if (!cards.length) throw new MediaValidationError("Choose a card to upload");
  if (cards.length > mediaPolicy.maximumBusinessCardsPerPlace) {
    throw new MediaValidationError(
      `A place may have at most ${mediaPolicy.maximumBusinessCardsPerPlace} business cards`,
    );
  }
  if (!isUuid(placeId)) throw new MediaValidationError("Place not found");

  const prepared: { id: string; key: string; processed: ProcessedImage }[] = [];
  for (const card of cards) {
    validateMediaUploadMetadata({
      size: card.contents.length,
      type: card.mimeType,
    });
    const id = randomUUID();
    prepared.push({
      id,
      key: displayKey(id),
      processed: await processImage(card.contents, { thumbnailFit: "inside" }),
    });
  }

  const storage = getMediaStorage();
  const written: string[] = [];
  try {
    for (const { key, processed } of prepared) {
      await storage.put(key, processed.display);
      written.push(key);
      await storage.put(thumbnailKeyFor(key), processed.thumbnail);
      written.push(thumbnailKeyFor(key));
    }
    await getSqlClient().begin(async (transaction) => {
      // Locking the place row keeps two uploads from both passing the limit.
      const [place] = await transaction<{ status: string }[]>`
        select status from places where id = ${placeId} for update
      `;
      const canAdd =
        place?.status === "published" ||
        (place && hasCapability(actor.role, "places.manageAny"));
      if (!canAdd) throw new MediaValidationError("Place not found");
      const [existing] = await transaction<
        { count: number; nextOrder: number }[]
      >`
        select count(*)::integer as count,
               coalesce(max(display_order), -1) + 1 as "nextOrder"
          from business_cards
         where user_id = ${actor.id} and place_id = ${placeId}
      `;
      if (
        existing!.count + prepared.length >
        mediaPolicy.maximumBusinessCardsPerPlace
      ) {
        throw new MediaValidationError(
          `A place may have at most ${mediaPolicy.maximumBusinessCardsPerPlace} business cards`,
        );
      }
      let displayOrder = existing!.nextOrder;
      for (const { id, key, processed } of prepared) {
        await transaction`
          insert into business_cards (id, user_id, place_id, storage_key, width, height, display_order)
          values (${id}, ${actor.id}, ${placeId}, ${key}, ${processed.width}, ${processed.height}, ${displayOrder++})
        `;
      }
    });
    return prepared.map(({ id }) => id);
  } catch (error) {
    await Promise.allSettled(written.map((key) => storage.delete(key)));
    throw error;
  }
}

/** Moves a card one place earlier or later among the owner's cards. */
export async function moveBusinessCard(
  actor: Actor,
  cardId: string,
  direction: "earlier" | "later",
) {
  requireCapability(actor, "visits.manageOwn");
  if (!isUuid(cardId)) throw new MediaValidationError("Card not found");
  await getSqlClient().begin(async (transaction) => {
    const [card] = await transaction<{ placeId: string }[]>`
      select place_id as "placeId" from business_cards
       where id = ${cardId} and user_id = ${actor.id}
    `;
    if (!card) throw new MediaValidationError("Card not found");
    const siblings = await transaction<{ id: string }[]>`
      select id from business_cards
       where user_id = ${actor.id} and place_id = ${card.placeId}
       order by display_order, created_at, id
         for update
    `;
    const ids = siblings.map(({ id }) => id);
    const from = ids.indexOf(cardId);
    const to = direction === "earlier" ? from - 1 : from + 1;
    if (to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to]!, ids[from]!];
    for (const [displayOrder, id] of ids.entries()) {
      await transaction`
        update business_cards
           set display_order = ${displayOrder}, updated_at = now()
         where id = ${id}
      `;
    }
  });
}

/** Deletes one of the viewer's cards and its files. */
export async function deleteBusinessCard(actor: Actor, cardId: string) {
  requireCapability(actor, "visits.manageOwn");
  if (!isUuid(cardId)) throw new MediaValidationError("Card not found");
  const [card] = await getSqlClient()<{ storageKey: string }[]>`
    delete from business_cards
     where id = ${cardId} and user_id = ${actor.id}
    returning storage_key as "storageKey"
  `;
  if (!card) throw new MediaValidationError("Card not found");
  const storage = getMediaStorage();
  await Promise.allSettled([
    storage.delete(card.storageKey),
    storage.delete(thumbnailKeyFor(card.storageKey)),
  ]);
}
