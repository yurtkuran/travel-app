import "server-only";

import type postgres from "postgres";
import { z } from "zod";
import { formatPhoneForCity } from "@/features/places/server/phone";

import { getSqlClient } from "@/db/client";
import {
  hasCapability,
  requireCapability,
  requireOwnership,
  type Actor,
} from "@/features/auth/permissions";
import { type PlaceLinkDisplay, withHttps } from "@/features/places/links";
import {
  listPlaceLinks,
  placeLinksSchema,
  replaceLabelledLinks,
} from "@/features/places/server/links";
import {
  primaryLinkColumns,
  primaryLinkFields,
  primaryLinkSelect,
  type PrimaryLinkUrls,
  syncPrimaryLinks,
} from "@/features/places/server/management";
import { isSafePublicHttpsUrl } from "@/features/places/server/urls";

export { isSafePublicHttpsUrl };

type Transaction = postgres.TransactionSql<Record<string, never>>;

const compactText = (value: string) => value.trim().replace(/\s+/g, " ");
const optionalText = (maximum: number, label: string, compact = true) =>
  z
    .string()
    .transform((value) => (compact ? compactText(value) : value.trim()))
    .pipe(
      z
        .string()
        .max(maximum, `${label} must be ${maximum} characters or fewer`),
    )
    .transform((value) => value || undefined)
    .optional()
    .default("");

const optionalUuid = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => value === "" || z.uuid().safeParse(value).success, {
      message: `Select a valid ${label}`,
    })
    .transform((value) => value || undefined)
    .optional()
    .default("");

const optionalHttpsUrl = z
  .string()
  .transform(withHttps)
  .pipe(
    z
      .string()
      .max(2048, "Source URL must be 2,048 characters or fewer")
      .refine(
        (value) => value === "" || isSafePublicHttpsUrl(value),
        "Enter a public HTTPS URL without embedded credentials",
      ),
  )
  .transform((value) => value || undefined)
  .optional()
  .default("");

// A YYYY-MM-DD string naming a real day (rejects 2026-02-30).
function isCalendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export const placeDraftSchema = z.object({
  addressCity: optionalText(120, "Address city"),
  addressLine2: optionalText(120, "Address Line 2"),
  categoryId: optionalUuid("category"),
  cityId: optionalUuid("city"),
  description: optionalText(5000, "Description", false),
  links: placeLinksSchema.optional().default([]),
  name: optionalText(160, "Place name"),
  phone: optionalText(50, "Phone number"),
  postalCode: optionalText(32, "Postal code"),
  recommendedOn: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || isCalendarDate(value),
      "Enter a valid recommendation date",
    )
    .transform((value) => value || undefined)
    .optional()
    .default(""),
  sourceName: optionalText(160, "Source"),
  sourceUrl: optionalHttpsUrl,
  streetAddress: optionalText(200, "Address"),
  submissionNotes: optionalText(5000, "Submission notes", false),
  typeLabel: optionalText(120, "Type or cuisine"),
  ...primaryLinkFields,
});

export type PlaceDraftInput = z.input<typeof placeDraftSchema>;

/** The private "How you found it" details, editable after a decision. */
export const placeProvenanceSchema = placeDraftSchema.pick({
  recommendedOn: true,
  sourceName: true,
  sourceUrl: true,
  submissionNotes: true,
});
export type PlaceProvenanceInput = z.input<typeof placeProvenanceSchema>;

export interface PlaceProvenance {
  recommendedOn: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  submissionNotes: string | null;
}
export type SubmissionIntent = "draft" | "submit";

export class PlaceSubmissionError extends Error {
  readonly field?: string;

  constructor(message: string, field?: string) {
    super(message);
    this.name = "PlaceSubmissionError";
    this.field = field;
  }
}

async function assertAvailableTaxonomy(
  transaction: Transaction,
  input: { categoryId?: string; cityId?: string },
) {
  if (input.cityId) {
    const [city] = await transaction<{ available: boolean }[]>`
      select exists(
        select 1 from cities where id = ${input.cityId} and is_active
      ) as available
    `;
    if (!city?.available) {
      throw new PlaceSubmissionError(
        "Select an active city from the list",
        "cityId",
      );
    }
  }

  if (input.categoryId) {
    const [category] = await transaction<{ available: boolean }[]>`
      select exists(
        select 1 from categories where id = ${input.categoryId} and is_active
      ) as available
    `;
    if (!category?.available) {
      throw new PlaceSubmissionError(
        "Select an active category from the list",
        "categoryId",
      );
    }
  }
}

function assertReadyToSubmit(input: z.output<typeof placeDraftSchema>) {
  if (!input.name) {
    throw new PlaceSubmissionError(
      "A place name is required before submission",
      "name",
    );
  }
  if (!input.cityId) {
    throw new PlaceSubmissionError(
      "A city is required before submission",
      "cityId",
    );
  }
  if (!input.categoryId) {
    throw new PlaceSubmissionError(
      "A category is required before submission",
      "categoryId",
    );
  }
}

export async function createPlaceDraft(
  actor: Actor,
  rawInput: PlaceDraftInput,
  intent: SubmissionIntent,
) {
  requireCapability(actor, "submissions.createOwn");
  const input = placeDraftSchema.parse(rawInput);
  if (intent === "submit") assertReadyToSubmit(input);
  const status = intent === "submit" ? "pending_review" : "draft";
  const sql = getSqlClient();

  return sql.begin(async (transaction) => {
    await assertAvailableTaxonomy(transaction, input);
    const phone = await formatPhoneForCity(
      transaction,
      input.cityId,
      input.phone,
    );
    const [place] = await transaction<{ id: string }[]>`
      insert into places (
        name,
        city_id,
        category_id,
        description,
        type_label,
        street_address,
        address_line_2,
        address_city,
        postal_code,
        phone,
        status,
        submitted_by_user_id,
        created_by_user_id,
        updated_by_user_id,
        submitted_at
      ) values (
        ${input.name || null},
        ${input.cityId || null},
        ${input.categoryId || null},
        ${input.description || null},
        ${input.typeLabel || null},
        ${input.streetAddress || null},
        ${input.addressLine2 || null},
        ${input.addressCity || null},
        ${input.postalCode || null},
        ${phone || null},
        ${status},
        ${actor.id},
        ${actor.id},
        ${actor.id},
        ${intent === "submit" ? new Date().toISOString() : null}
      )
      returning id
    `;
    if (!place) throw new Error("Place creation did not return a record");

    await transaction`
      insert into place_submission_provenance (
        place_id,
        submitter_user_id,
        source_name,
        source_url,
        recommended_on,
        submission_notes
      ) values (
        ${place.id},
        ${actor.id},
        ${input.sourceName || null},
        ${input.sourceUrl || null},
        ${input.recommendedOn || null},
        ${input.submissionNotes || null}
      )
    `;

    await replaceLabelledLinks(transaction, place.id, input.links, {
      actorId: actor.id,
      share: false,
    });
    await syncPrimaryLinks(transaction, place.id, input);

    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values (
        'user',
        ${actor.id},
        ${intent === "submit" ? "place.submitted" : "place.draft_created"},
        'place',
        ${place.id}
      )
    `;
    return { id: place.id, status };
  });
}

export async function updatePlaceDraft(
  actor: Actor,
  placeId: string,
  rawInput: PlaceDraftInput,
  intent: SubmissionIntent,
) {
  requireCapability(actor, "submissions.manageOwn");
  const input = placeDraftSchema.parse(rawInput);
  if (intent === "submit") assertReadyToSubmit(input);
  const status = intent === "submit" ? "pending_review" : "draft";
  const sql = getSqlClient();

  return sql.begin(async (transaction) => {
    const [draft] = await transaction<
      { status: string; submittedByUserId: string | null }[]
    >`
      select status,
             submitted_by_user_id as "submittedByUserId"
        from places
       where id = ${placeId}
       for update
    `;
    if (!draft) throw new PlaceSubmissionError("Draft not found");
    requireOwnership(actor, draft.submittedByUserId ?? "");
    // A submission can be edited until an administrator decides on it.
    if (draft.status !== "draft" && draft.status !== "pending_review") {
      throw new PlaceSubmissionError(
        "This submission has already been reviewed and can no longer be edited",
      );
    }
    const wasPending = draft.status === "pending_review";

    await assertAvailableTaxonomy(transaction, input);
    const phone = await formatPhoneForCity(
      transaction,
      input.cityId,
      input.phone,
    );
    await transaction`
      update places
         set name = ${input.name || null},
             city_id = ${input.cityId || null},
             category_id = ${input.categoryId || null},
             description = ${input.description || null},
             type_label = ${input.typeLabel || null},
             street_address = ${input.streetAddress || null},
             address_line_2 = ${input.addressLine2 || null},
             address_city = ${input.addressCity || null},
             postal_code = ${input.postalCode || null},
             phone = ${phone || null},
             status = ${status},
             -- An edited pending submission keeps its place in the queue.
             submitted_at = case when ${intent === "submit"}
                                 then coalesce(submitted_at, now()) end,
             updated_by_user_id = ${actor.id},
             updated_at = now()
       where id = ${placeId}
    `;
    await transaction`
      update place_submission_provenance
         set source_name = ${input.sourceName || null},
             source_url = ${input.sourceUrl || null},
             recommended_on = ${input.recommendedOn || null},
             submission_notes = ${input.submissionNotes || null},
             updated_at = now()
       where place_id = ${placeId}
    `;
    await replaceLabelledLinks(transaction, placeId, input.links, {
      actorId: actor.id,
      share: false,
    });
    await syncPrimaryLinks(transaction, placeId, input);
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values (
        'user',
        ${actor.id},
        ${
          intent === "draft"
            ? wasPending
              ? "place.returned_to_draft"
              : "place.draft_updated"
            : wasPending
              ? "place.submission_updated"
              : "place.submitted"
        },
        'place',
        ${placeId}
      )
    `;
    return { id: placeId, status, wasPending };
  });
}

export interface SubmissionListItem {
  categoryName: string | null;
  cityName: string | null;
  id: string;
  name: string | null;
  status: string;
  updatedAt: string;
}

export async function listOwnSubmissions(actor: Actor) {
  requireCapability(actor, "submissions.manageOwn");
  return getSqlClient()<SubmissionListItem[]>`
    select p.id,
           p.name,
           p.status,
           p.updated_at::text as "updatedAt",
           c.name as "cityName",
           cat.name as "categoryName"
      from places p
      left join cities c on c.id = p.city_id
      left join categories cat on cat.id = p.category_id
     where p.submitted_by_user_id = ${actor.id}
     order by p.updated_at desc, p.id desc
  `;
}

export interface OwnedSubmissionDetail
  extends SubmissionListItem, PrimaryLinkUrls {
  addressLine2: string | null;
  addressCity: string | null;
  categoryId: string | null;
  cityId: string | null;
  description: string | null;
  links: PlaceLinkDisplay[];
  phone: string | null;
  postalCode: string | null;
  moderationReason: string | null;
  recommendedOn: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  streetAddress: string | null;
  submissionNotes: string | null;
  submittedByUserId: string | null;
  typeLabel: string | null;
}

export async function getOwnSubmission(actor: Actor, placeId: string) {
  requireCapability(actor, "submissions.manageOwn");
  const sql = getSqlClient();
  const [submission] = await sql<Omit<OwnedSubmissionDetail, "links">[]>`
    select p.id,
           p.name,
           p.status,
           p.updated_at::text as "updatedAt",
           p.description,
           p.type_label as "typeLabel",
           p.street_address as "streetAddress",
           p.address_line_2 as "addressLine2",
           p.address_city as "addressCity",
           p.postal_code as "postalCode",
           p.phone,
           p.city_id as "cityId",
           p.category_id as "categoryId",
           p.moderation_reason as "moderationReason",
           p.submitted_by_user_id as "submittedByUserId",
           c.name as "cityName",
           cat.name as "categoryName",
           provenance.source_name as "sourceName",
           provenance.source_url as "sourceUrl",
           provenance.recommended_on::text as "recommendedOn",
           provenance.submission_notes as "submissionNotes",
           ${sql.unsafe(primaryLinkColumns)}
      from places p
      left join cities c on c.id = p.city_id
      left join categories cat on cat.id = p.category_id
      left join place_submission_provenance provenance on provenance.place_id = p.id
      left join lateral (${sql.unsafe(primaryLinkSelect)}) links on true
     where p.id = ${placeId}
       and p.submitted_by_user_id = ${actor.id}
  `;
  if (!submission) return null;
  requireOwnership(actor, submission.submittedByUserId ?? "");
  return { ...submission, links: await listPlaceLinks(sql, submission.id) };
}

export async function listSubmissionTaxonomy(actor: Actor) {
  requireCapability(actor, "submissions.createOwn");
  const sql = getSqlClient();
  const [cities, categories] = await Promise.all([
    sql<{ id: string; label: string }[]>`
      select id, concat_ws(', ', name, region, country) as label
        from cities
       where is_active
       order by name, region, country
    `,
    sql<{ id: string; label: string }[]>`
      select id, name as label
        from categories
       where is_active
       order by display_order, name
    `,
  ]);
  return { categories, cities };
}

/** An administrator's view of a place's private "How you found it" details. */
export async function getPlaceProvenance(
  actor: Actor,
  placeId: string,
): Promise<PlaceProvenance | null> {
  requireCapability(actor, "places.manageAny");
  const [provenance] = await getSqlClient()<PlaceProvenance[]>`
    select source_name as "sourceName",
           source_url as "sourceUrl",
           recommended_on::text as "recommendedOn",
           submission_notes as "submissionNotes"
      from place_submission_provenance
     where place_id = ${placeId}
  `;
  return provenance ?? null;
}

/**
 * Updates the private "How you found it" details. The submitter may do this
 * at any time, including after approval; administrators may do it for any
 * place, which also covers places they added or imported.
 */
export async function updatePlaceProvenance(
  actor: Actor,
  placeId: string,
  rawInput: PlaceProvenanceInput,
) {
  const input = placeProvenanceSchema.parse(rawInput);
  const isAdministrator = hasCapability(actor.role, "places.manageAny");
  if (!isAdministrator) requireCapability(actor, "submissions.manageOwn");
  await getSqlClient().begin(async (transaction) => {
    const [place] = await transaction<{ submittedByUserId: string | null }[]>`
      select submitted_by_user_id as "submittedByUserId"
        from places
       where id = ${placeId}
       for update
    `;
    if (!place) throw new PlaceSubmissionError("Place not found");
    if (!isAdministrator)
      requireOwnership(actor, place.submittedByUserId ?? "");
    await transaction`
      insert into place_submission_provenance (
        place_id, submitter_user_id, source_name, source_url, recommended_on, submission_notes
      ) values (
        ${placeId},
        ${place.submittedByUserId ?? actor.id},
        ${input.sourceName || null},
        ${input.sourceUrl || null},
        ${input.recommendedOn || null},
        ${input.submissionNotes || null}
      )
      on conflict (place_id) do update
        set source_name = excluded.source_name,
            source_url = excluded.source_url,
            recommended_on = excluded.recommended_on,
            submission_notes = excluded.submission_notes,
            updated_at = now()
    `;
    await transaction`
      insert into audit_events (actor_type, actor_user_id, action, target_type, target_id)
      values ('user', ${actor.id}, 'place.provenance_updated', 'place', ${placeId})
    `;
  });
}
