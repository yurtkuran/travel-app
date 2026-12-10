import "server-only";

import type postgres from "postgres";

import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";
import { getMediaStorage } from "@/features/media/server/storage";
import { PlaceManagementError } from "@/features/places/server/management";

type Transaction = postgres.TransactionSql<Record<string, never>>;
type Database = ReturnType<typeof getSqlClient> | Transaction;

/** What deleting a place would remove, or why it cannot be deleted. */
export interface PlaceDeletionCheck {
  /** Reasons the place must be kept; empty when it can be deleted. */
  blockers: string[];
  /** The deleting admin's own records that go with the place. */
  removes: {
    businessCards: number;
    images: number;
    visits: number;
  };
}

/** Thrown when a place still has history that deleting would destroy. */
export class PlaceDeletionBlockedError extends PlaceManagementError {
  constructor(readonly blockers: string[]) {
    super(`This place cannot be deleted: ${blockers.join("; ")}`);
    this.name = "PlaceDeletionBlockedError";
  }
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

async function inspect(database: Database, actor: Actor, placeId: string) {
  const query = database as Transaction;
  const [place] = await query<
    {
      businessCards: number;
      images: number;
      otherCards: number;
      otherVisits: number;
      proposals: number;
      reviews: number;
      status: string;
      submittedByOther: boolean;
      visits: number;
    }[]
  >`
    select p.status,
           p.submitted_by_user_id is not null
             and p.submitted_by_user_id <> ${actor.id} as "submittedByOther",
           (select count(*)::integer from reviews where place_id = p.id) as reviews,
           (select count(*)::integer from place_change_proposals where place_id = p.id) as proposals,
           (select count(*)::integer from visits where place_id = p.id and user_id <> ${actor.id}) as "otherVisits",
           (select count(*)::integer from business_cards where place_id = p.id and user_id <> ${actor.id}) as "otherCards",
           (select count(*)::integer from visits where place_id = p.id and user_id = ${actor.id}) as visits,
           (select count(*)::integer from business_cards where place_id = p.id and user_id = ${actor.id}) as "businessCards",
           (select count(*)::integer from media where place_id = p.id) as images
      from places p
     where p.id = ${placeId}
  `;
  if (!place) return null;

  const blockers: string[] = [];
  if (place.status === "published") {
    blockers.push("it is still published (unpublish it first)");
  } else if (!["archived", "unpublished"].includes(place.status)) {
    blockers.push(`it is a ${place.status.replace("_", " ")} submission`);
  }
  if (place.submittedByOther) blockers.push("another person submitted it");
  if (place.reviews) blockers.push(`it has ${plural(place.reviews, "review")}`);
  if (place.proposals) {
    blockers.push(`it has ${plural(place.proposals, "change proposal")}`);
  }
  if (place.otherVisits) {
    blockers.push(
      `other people have recorded ${plural(place.otherVisits, "visit")}`,
    );
  }
  if (place.otherCards) {
    blockers.push(
      `other people have saved ${plural(place.otherCards, "business card")}`,
    );
  }
  return {
    blockers,
    removes: {
      businessCards: place.businessCards,
      images: place.images,
      visits: place.visits,
    },
  } satisfies PlaceDeletionCheck;
}

/** Whether `actor` may delete a place, and what deleting would remove. */
export async function checkPlaceDeletion(
  actor: Actor,
  placeId: string,
): Promise<PlaceDeletionCheck | null> {
  requireCapability(actor, "places.manageAny");
  return inspect(getSqlClient(), actor, placeId);
}

/**
 * Permanently deletes an unpublished or archived place that only the
 * deleting admin has used, with the admin's own visits and business cards,
 * the place's images, links, and private source, and their files. Places
 * with anyone else's history cannot be deleted; archive them instead.
 */
export async function deletePlace(actor: Actor, placeId: string) {
  requireCapability(actor, "places.manageAny");
  requireCapability(actor, "places.publish");
  const keys = await getSqlClient().begin(async (transaction) => {
    const [place] = await transaction<{ name: string }[]>`
      select name from places where id = ${placeId} for update
    `;
    if (!place) throw new PlaceManagementError("Place not found");
    const check = await inspect(transaction, actor, placeId);
    if (check?.blockers.length) {
      throw new PlaceDeletionBlockedError(check.blockers);
    }

    const files = await transaction<{ storageKey: string }[]>`
      select storage_key as "storageKey" from media where place_id = ${placeId}
      union all
      select storage_key from visit_photos where place_id = ${placeId}
      union all
      select storage_key from business_cards where place_id = ${placeId}
    `;
    // Visits keep a place from being deleted by accident, so the admin's
    // own go first; their ratings and photos go with them.
    await transaction`delete from visits where place_id = ${placeId}`;
    await transaction`delete from places where id = ${placeId}`;
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id, metadata)
      values ('user', ${actor.id}, 'place.deleted', 'place', ${placeId}, jsonb_build_object('name', ${place.name}::text))
    `;
    return files.map(({ storageKey }) => storageKey);
  });

  // Files go once the records are gone; a missing file is not an error.
  const storage = getMediaStorage();
  await Promise.allSettled(
    keys.flatMap((key) => [
      storage.delete(key),
      storage.delete(key.replace(/\/display\.webp$/, "/thumbnail.webp")),
    ]),
  );
}

/**
 * Archives a place, hiding it from the public and the default admin list
 * while keeping all of its history, or restores it as unpublished.
 */
export async function setPlaceArchived(
  actor: Actor,
  placeId: string,
  archived: boolean,
) {
  requireCapability(actor, "places.manageAny");
  requireCapability(actor, "places.publish");
  await getSqlClient().begin(async (transaction) => {
    const result = archived
      ? await transaction`
          update places
             set status = 'archived', archived_at = now(),
                 published_by_user_id = null, published_at = null,
                 updated_by_user_id = ${actor.id}, updated_at = now()
           where id = ${placeId} and status in ('published', 'unpublished')
        `
      : await transaction`
          update places
             set status = 'unpublished', archived_at = null,
                 updated_by_user_id = ${actor.id}, updated_at = now()
           where id = ${placeId} and status = 'archived'
        `;
    if (!result.count) {
      throw new PlaceManagementError(
        "Place is no longer in the expected state",
      );
    }
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, ${archived ? "place.archived" : "place.restored"}, 'place', ${placeId})
    `;
  });
}
