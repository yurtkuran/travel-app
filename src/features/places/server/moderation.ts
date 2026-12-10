import "server-only";

import { z } from "zod";

import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";
import type {
  PlaceLinkDisplay,
  PlaceProfileUrls,
} from "@/features/places/links";
import {
  listPlaceLinks,
  shareCustomLinkLabels,
} from "@/features/places/server/links";
import {
  primaryLinkColumns,
  primaryLinkSelect,
  type PrimaryLinkUrls,
} from "@/features/places/server/management";

const moderationListSchema = z.object({
  page: z.coerce.number().int().positive().default(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20).catch(20),
  sort: z.enum(["oldest", "recent", "name"]).default("oldest").catch("oldest"),
});

const rejectionSchema = z
  .string()
  .trim()
  .min(1, "A rejection reason is required")
  .max(2000, "The rejection reason must be 2,000 characters or fewer");

export class PlaceModerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceModerationError";
  }
}

function slugify(value: string) {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 180)
      .replace(/-+$/g, "") || "place"
  );
}

async function lockPendingSubmission(
  transaction: import("postgres").TransactionSql<Record<string, never>>,
  placeId: string,
) {
  const [place] = await transaction<
    {
      category_id: string | null;
      city_id: string | null;
      name: string | null;
      status: string;
    }[]
  >`
    select name, city_id, category_id, status
      from places
     where id = ${placeId}
     for update
  `;
  if (!place) throw new PlaceModerationError("Submission not found");
  if (place.status !== "pending_review") {
    throw new PlaceModerationError(
      "This submission is no longer waiting for review",
    );
  }
  return place;
}

export interface ModerationListItem {
  categoryName: string;
  cityName: string;
  id: string;
  name: string;
  sourceName: string | null;
  submittedAt: string;
  submitterName: string | null;
}

export async function listPendingSubmissions(
  actor: Actor,
  rawInput: z.input<typeof moderationListSchema> = {},
) {
  requireCapability(actor, "submissions.moderate");
  const input = moderationListSchema.parse(rawInput);
  const offset = (input.page - 1) * input.pageSize;
  const sql = getSqlClient();
  const order =
    input.sort === "recent"
      ? sql`p.submitted_at desc, p.id desc`
      : input.sort === "name"
        ? sql`p.name, p.submitted_at, p.id`
        : sql`p.submitted_at, p.id`;
  const [items, totals] = await Promise.all([
    sql<ModerationListItem[]>`
      select p.id,
             p.name,
             p.submitted_at::text as "submittedAt",
             city.name as "cityName",
             category.name as "categoryName",
             provenance.source_name as "sourceName",
             submitter.name as "submitterName"
        from places p
        join cities city on city.id = p.city_id
        join categories category on category.id = p.category_id
        left join place_submission_provenance provenance on provenance.place_id = p.id
        left join "user" submitter on submitter.id = p.submitted_by_user_id
       where p.status = 'pending_review'
       order by ${order}
       limit ${input.pageSize}
      offset ${offset}
    `,
    sql<{ count: number }[]>`
      select count(*)::integer as count
        from places
       where status = 'pending_review'
    `,
  ]);
  return {
    items,
    page: input.page,
    pageSize: input.pageSize,
    total: totals[0]?.count ?? 0,
  };
}

export interface ModerationDetail extends ModerationListItem, PrimaryLinkUrls {
  addressLine2: string | null;
  addressCity: string | null;
  description: string | null;
  links: PlaceLinkDisplay[];
  phone: string | null;
  postalCode: string | null;
  recommendedOn: string | null;
  sourceUrl: string | null;
  streetAddress: string | null;
  submissionNotes: string | null;
  typeLabel: string | null;
}

export async function getSubmissionForModeration(
  actor: Actor,
  placeId: string,
) {
  requireCapability(actor, "submissions.moderate");
  const sql = getSqlClient();
  const [submission] = await sql<Omit<ModerationDetail, "links">[]>`
    select p.id,
           p.name,
           p.submitted_at::text as "submittedAt",
           p.description,
           p.type_label as "typeLabel",
           p.street_address as "streetAddress",
           p.address_line_2 as "addressLine2",
           p.address_city as "addressCity",
           p.postal_code as "postalCode",
           p.phone,
           city.name as "cityName",
           category.name as "categoryName",
           provenance.source_name as "sourceName",
           provenance.source_url as "sourceUrl",
           provenance.recommended_on::text as "recommendedOn",
           provenance.submission_notes as "submissionNotes",
           submitter.name as "submitterName",
           ${sql.unsafe(primaryLinkColumns)}
      from places p
      join cities city on city.id = p.city_id
      join categories category on category.id = p.category_id
      left join place_submission_provenance provenance on provenance.place_id = p.id
      left join "user" submitter on submitter.id = p.submitted_by_user_id
      left join lateral (${sql.unsafe(primaryLinkSelect)}) links on true
     where p.id = ${placeId}
       and p.status = 'pending_review'
  `;
  if (!submission) return null;
  return { ...submission, links: await listPlaceLinks(sql, submission.id) };
}

export async function publishSubmission(actor: Actor, placeId: string) {
  requireCapability(actor, "submissions.moderate");
  requireCapability(actor, "places.publish");
  const sql = getSqlClient();

  return sql.begin(async (transaction) => {
    const place = await lockPendingSubmission(transaction, placeId);
    if (!place.name || !place.city_id || !place.category_id) {
      throw new PlaceModerationError(
        "The submission is missing information required for publication",
      );
    }
    const [taxonomy] = await transaction<
      { category_active: boolean; city_active: boolean }[]
    >`
      select city.is_active as city_active,
             category.is_active as category_active
        from cities city, categories category
       where city.id = ${place.city_id}
         and category.id = ${place.category_id}
    `;
    if (!taxonomy?.city_active || !taxonomy.category_active) {
      throw new PlaceModerationError(
        "The city and category must be active before publication",
      );
    }

    const slug = slugify(place.name);
    await transaction`
      update places
         set status = 'published',
             slug = ${slug},
             published_by_user_id = ${actor.id},
             moderated_by_user_id = ${actor.id},
             updated_by_user_id = ${actor.id},
             moderation_reason = null,
             published_at = now(),
             moderated_at = now(),
             updated_at = now()
       where id = ${placeId}
    `;
    await shareCustomLinkLabels(transaction, placeId, actor.id);
    await transaction`
      update media set status = 'published', updated_at = now()
       where place_id = ${placeId} and status = 'draft'
    `;
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, 'place.published', 'place', ${placeId})
    `;
    return { id: placeId, slug };
  });
}

export async function rejectSubmission(
  actor: Actor,
  placeId: string,
  rawReason: string,
) {
  requireCapability(actor, "submissions.moderate");
  const reason = rejectionSchema.parse(rawReason);
  const sql = getSqlClient();

  await sql.begin(async (transaction) => {
    await lockPendingSubmission(transaction, placeId);
    await transaction`
      update places
         set status = 'rejected',
             moderated_by_user_id = ${actor.id},
             updated_by_user_id = ${actor.id},
             moderation_reason = ${reason},
             moderated_at = now(),
             updated_at = now()
       where id = ${placeId}
    `;
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, 'place.rejected', 'place', ${placeId})
    `;
  });
}

export interface PublicPlaceDetail extends PlaceProfileUrls {
  addressLine2: string | null;
  addressCity: string | null;
  /** Address city (or the browse city), region, and country. */
  addressLocality: string;
  categoryName: string;
  categoryId: string;
  cityCountryCode: string | null;
  cityLabel: string;
  description: string | null;
  id: string;
  latitude: string | null;
  links: PlaceLinkDisplay[];
  longitude: string | null;
  mapListing: string | null;
  name: string;
  officialWebsite: string | null;
  phone: string | null;
  postalCode: string | null;
  slug: string;
  streetAddress: string | null;
  typeLabel: string | null;
}

export async function getPublishedPlace(
  placeId: string,
): Promise<PublicPlaceDetail | null> {
  const sql = getSqlClient();
  const [place] = await sql<Omit<PublicPlaceDetail, "links">[]>`
    select p.id,
           p.name,
           p.slug,
           p.description,
           p.type_label as "typeLabel",
           p.street_address as "streetAddress",
           p.address_line_2 as "addressLine2",
           p.address_city as "addressCity",
           p.postal_code as "postalCode",
           p.phone,
           p.latitude::text as latitude,
           p.longitude::text as longitude,
           ${sql.unsafe(primaryLinkColumns)},
           concat_ws(', ', city.name, city.region, city.country) as "cityLabel",
           concat_ws(', ', coalesce(p.address_city, city.name), city.region, city.country) as "addressLocality",
           category.name as "categoryName",
           category.id as "categoryId",
           city.country_code as "cityCountryCode"
      from places p
      join cities city on city.id = p.city_id
      join categories category on category.id = p.category_id
      left join lateral (${sql.unsafe(primaryLinkSelect)}) links on true
     where p.id = ${placeId}
       and p.status = 'published'
  `;
  if (!place) return null;
  return { ...place, links: await listPlaceLinks(sql, place.id) };
}
