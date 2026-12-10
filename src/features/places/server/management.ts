import "server-only";
import { z } from "zod";
import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";
import {
  isProfileUrl,
  type PlaceLinkDisplay,
  placeProfileLinks,
  type PlaceProfileKey,
  type PlaceProfileUrls,
  withHttps,
} from "@/features/places/links";
import {
  listPlaceLinks,
  placeLinksSchema,
  replaceLabelledLinks,
} from "@/features/places/server/links";
import { isSafePublicHttpsUrl } from "@/features/places/server/urls";
import { placeholderCategory } from "@/features/taxonomy/placeholder";
import { formatPhoneForCity } from "@/features/places/server/phone";

type Transaction = import("postgres").TransactionSql<Record<string, never>>;

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null);
const optionalCoordinate = (minimum: number, maximum: number) =>
  z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (Number.isFinite(Number(value)) &&
          Number(value) >= minimum &&
          Number(value) <= maximum),
      `Enter a value from ${minimum} to ${maximum}`,
    )
    .optional()
    .transform((value) => value || null);
const optionalHttpsUrl = z
  .string()
  .transform(withHttps)
  .pipe(
    z
      .string()
      .max(2048)
      .refine(
        (value) => value === "" || isSafePublicHttpsUrl(value),
        "Enter a public HTTPS URL without embedded credentials",
      ),
  )
  .optional()
  .transform((value) => value || null);
const profileUrl = (key: PlaceProfileKey) => {
  const { domain, label } = placeProfileLinks.find(
    (profile) => profile.key === key,
  )!;
  return optionalHttpsUrl.refine(
    (value) => !value || isProfileUrl(domain, value),
    `Enter a ${label} address`,
  );
};

/**
 * Columns for a place's fixed links, read from `place_links` in a lateral
 * join aliased `links`. Built from constants only, so it is safe to splice.
 */
export const primaryLinkSelect = `select max(url) filter (where type = 'official_website') as "officialWebsite", max(url) filter (where type = 'map_listing') as "mapListing", ${placeProfileLinks
  .map(({ key }) => `max(url) filter (where type = '${key}') as "${key}"`)
  .join(", ")} from place_links where place_id = p.id`;
export const primaryLinkColumns = [
  "officialWebsite",
  "mapListing",
  ...placeProfileLinks.map(({ key }) => key),
]
  .map((key) => `links."${key}"`)
  .join(", ");

const managedPlaceListSchema = z.object({
  page: z.coerce.number().int().positive().default(1).catch(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20).catch(20),
  q: z.string().trim().max(100).default("").catch(""),
  sort: z
    .enum(["name", "name_desc", "recent"])
    .default("recent")
    .catch("recent"),
  status: z
    .enum([
      "all",
      "published",
      "unpublished",
      "pending_review",
      "needs_category",
      "archived",
    ])
    .default("all")
    .catch("all"),
});
/** The fixed links: website, map listing, and review and social pages. */
export const primaryLinkFields = {
  mapListing: optionalHttpsUrl,
  officialWebsite: optionalHttpsUrl,
  facebook: profileUrl("facebook"),
  instagram: profileUrl("instagram"),
  linkedin: profileUrl("linkedin"),
  yelp: profileUrl("yelp"),
  youtube: profileUrl("youtube"),
};
export type PrimaryLinkUrls = PlaceProfileUrls & {
  mapListing: string | null;
  officialWebsite: string | null;
};

export const canonicalPlaceSchema = z
  .object({
    addressCity: optional(120),
    addressLine2: optional(120),
    categoryId: z.uuid(),
    cityId: z.uuid(),
    description: optional(5000),
    latitude: optionalCoordinate(-90, 90),
    // Omitted links leave the stored labelled links unchanged.
    links: placeLinksSchema.optional(),
    longitude: optionalCoordinate(-180, 180),
    name: z.string().trim().min(1).max(160),
    phone: optional(50),
    postalCode: optional(32),
    streetAddress: optional(200),
    typeLabel: optional(120),
    ...primaryLinkFields,
  })
  .refine((value) => Boolean(value.latitude) === Boolean(value.longitude), {
    message: "Latitude and longitude must be supplied together",
    path: ["longitude"],
  });
export type CanonicalPlaceInput = z.input<typeof canonicalPlaceSchema>;
export type ManagedPlaceListInput = z.input<typeof managedPlaceListSchema>;
export class PlaceManagementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlaceManagementError";
  }
}
/** A place cannot be published while its category is inactive. */
export class PlaceCategoryRequiredError extends PlaceManagementError {
  constructor() {
    super("Choose an active category before publishing this place");
    this.name = "PlaceCategoryRequiredError";
  }
}
const slugify = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 180) || "place";

async function validateTaxonomy(
  transaction: import("postgres").TransactionSql<Record<string, never>>,
  cityId: string,
  categoryId: string,
  allowPlaceholderCategory = false,
) {
  const placeholder = allowPlaceholderCategory ? placeholderCategory.id : null;
  const [row] = await transaction<
    { valid: boolean }[]
  >`select exists(select 1 from cities where id = ${cityId} and is_active) and exists(select 1 from categories where id = ${categoryId} and (is_active or id = ${placeholder})) as valid`;
  if (!row?.valid)
    throw new PlaceManagementError("Select an active city and category");
}

export interface ManagedPlace extends PlaceProfileUrls {
  categoryId: string;
  categoryName: string;
  cityId: string;
  cityName: string;
  id: string;
  name: string;
  slug: string;
  status: string;
  description: string | null;
  typeLabel: string | null;
  streetAddress: string | null;
  addressLine2: string | null;
  addressCity: string | null;
  postalCode: string | null;
  phone: string | null;
  latitude: string | null;
  longitude: string | null;
  mapListing: string | null;
  officialWebsite: string | null;
  updatedAt: string;
}

export interface ManagedPlaceDetail extends ManagedPlace {
  links: PlaceLinkDisplay[];
}

export async function listManagedPlaces(
  actor: Actor,
  rawInput: ManagedPlaceListInput = {},
) {
  requireCapability(actor, "places.manageAny");
  const input = managedPlaceListSchema.parse(rawInput);
  const offset = (input.page - 1) * input.pageSize;
  const sql = getSqlClient();
  // Archived places show only when asked for; "all" means active ones,
  // including submissions waiting for review. Private drafts never show.
  const statusFilter = () =>
    input.status === "archived" ||
    input.status === "published" ||
    input.status === "unpublished" ||
    input.status === "pending_review"
      ? sql`p.status = ${input.status}`
      : input.status === "needs_category"
        ? sql`p.status in ('published', 'unpublished') and not category.is_active`
        : sql`p.status in ('published', 'unpublished', 'pending_review')`;
  const order =
    input.sort === "name"
      ? sql`p.name, p.id`
      : input.sort === "name_desc"
        ? sql`p.name desc, p.id desc`
        : sql`p.updated_at desc, p.id desc`;
  const [items, [count]] = await Promise.all([
    sql<ManagedPlace[]>`
      select p.id, p.name, p.slug, p.status, p.city_id as "cityId", p.category_id as "categoryId", p.description, p.type_label as "typeLabel", p.street_address as "streetAddress", p.address_line_2 as "addressLine2", p.address_city as "addressCity", p.postal_code as "postalCode", p.phone, p.latitude::text as latitude, p.longitude::text as longitude, ${sql.unsafe(primaryLinkColumns)}, p.updated_at::text as "updatedAt", city.name as "cityName", category.name as "categoryName"
      from places p join cities city on city.id = p.city_id join categories category on category.id = p.category_id
      left join lateral (${sql.unsafe(primaryLinkSelect)}) links on true
      where ${statusFilter()}
        and (${input.q} = '' or position(lower(${input.q}) in lower(concat_ws(' ', p.name, city.name, category.name))) > 0)
      order by ${order}
      limit ${input.pageSize} offset ${offset}
    `,
    sql<{ total: number }[]>`
      select count(*)::integer as total
      from places p join cities city on city.id = p.city_id join categories category on category.id = p.category_id
      where ${statusFilter()}
        and (${input.q} = '' or position(lower(${input.q}) in lower(concat_ws(' ', p.name, city.name, category.name))) > 0)
    `,
  ]);
  return {
    input,
    items,
    page: input.page,
    pageSize: input.pageSize,
    total: count?.total ?? 0,
  };
}

export async function getManagedPlace(
  actor: Actor,
  placeId: string,
): Promise<ManagedPlaceDetail | null> {
  requireCapability(actor, "places.manageAny");
  const sql = getSqlClient();
  const [place] = await sql<ManagedPlace[]>`
    select p.id, p.name, p.slug, p.status, p.city_id as "cityId", p.category_id as "categoryId", p.description, p.type_label as "typeLabel", p.street_address as "streetAddress", p.address_line_2 as "addressLine2", p.address_city as "addressCity", p.postal_code as "postalCode", p.phone, p.latitude::text as latitude, p.longitude::text as longitude, ${sql.unsafe(primaryLinkColumns)}, p.updated_at::text as "updatedAt", city.name as "cityName", category.name as "categoryName"
    from places p join cities city on city.id = p.city_id join categories category on category.id = p.category_id
    left join lateral (${sql.unsafe(primaryLinkSelect)}) links on true
    where p.id = ${placeId}
  `;
  if (!place) return null;
  return { ...place, links: await listPlaceLinks(sql, place.id) };
}

/** Replaces the fixed links: website, map listing, and profile pages. */
export async function syncPrimaryLinks(
  transaction: Transaction,
  placeId: string,
  input: PrimaryLinkUrls,
) {
  await transaction`
    delete from place_links where place_id=${placeId} and type <> 'other'
  `;
  const links = [
    { type: "official_website", url: input.officialWebsite },
    { type: "map_listing", url: input.mapListing },
    ...placeProfileLinks.map(({ key }) => ({ type: key, url: input[key] })),
  ];
  for (const [index, { type, url }] of links.entries()) {
    if (!url) continue;
    await transaction`
      insert into place_links (place_id, type, url, display_order)
      values (${placeId}, ${type}, ${url}, ${index})
    `;
  }
}

/**
 * Creates a place as an admin. It is published at once unless `publish` is
 * false, which leaves it unpublished for review, as imports do. Imports may
 * also use the placeholder category, which only unpublished places can have.
 */
export async function createCanonicalPlace(
  actor: Actor,
  raw: CanonicalPlaceInput,
  {
    allowPlaceholderCategory = false,
    publish = true,
  }: { allowPlaceholderCategory?: boolean; publish?: boolean } = {},
) {
  requireCapability(actor, "places.manageAny");
  requireCapability(actor, "places.publish");
  const input = canonicalPlaceSchema.parse(raw);
  return getSqlClient().begin(async (transaction) => {
    await validateTaxonomy(
      transaction,
      input.cityId,
      input.categoryId,
      allowPlaceholderCategory && !publish,
    );
    const phone = await formatPhoneForCity(
      transaction,
      input.cityId,
      input.phone,
    );
    const slug = slugify(input.name);
    const [place] = await transaction<
      { id: string }[]
    >`insert into places (name, slug, city_id, category_id, description, type_label, street_address, address_line_2, address_city, postal_code, latitude, longitude, phone, status, created_by_user_id, updated_by_user_id, published_by_user_id, published_at) values (${input.name}, ${slug}, ${input.cityId}, ${input.categoryId}, ${input.description}, ${input.typeLabel}, ${input.streetAddress}, ${input.addressLine2}, ${input.addressCity}, ${input.postalCode}, ${input.latitude}, ${input.longitude}, ${phone}, ${publish ? "published" : "unpublished"}, ${actor.id}, ${actor.id}, ${publish ? actor.id : null}, ${publish ? new Date().toISOString() : null}) returning id`;
    if (!place) throw new Error("Place creation did not return a record");
    await syncPrimaryLinks(transaction, place.id, input);
    await replaceLabelledLinks(transaction, place.id, input.links ?? [], {
      actorId: actor.id,
      share: true,
    });
    await transaction`insert into audit_events (actor_type, actor_user_id, action, target_type, target_id) values ('user', ${actor.id}, ${publish ? "place.created_published" : "place.created_unpublished"}, 'place', ${place.id})`;
    return { id: place.id, slug };
  });
}

export async function updateCanonicalPlace(
  actor: Actor,
  placeId: string,
  raw: CanonicalPlaceInput,
) {
  requireCapability(actor, "places.manageAny");
  const input = canonicalPlaceSchema.parse(raw);
  return getSqlClient().begin(async (transaction) => {
    await validateTaxonomy(transaction, input.cityId, input.categoryId);
    const phone = await formatPhoneForCity(
      transaction,
      input.cityId,
      input.phone,
    );
    const slug = slugify(input.name);
    // The admin form has no coordinate inputs; keep stored coordinates unless
    // a caller (such as a future geocoder) supplies a replacement pair.
    const replaceCoordinates =
      raw.latitude !== undefined || raw.longitude !== undefined;
    const result =
      await transaction`update places set name=${input.name}, slug=${slug}, city_id=${input.cityId}, category_id=${input.categoryId}, description=${input.description}, type_label=${input.typeLabel}, street_address=${input.streetAddress}, address_line_2=${input.addressLine2}, address_city=${input.addressCity}, postal_code=${input.postalCode}, latitude=case when ${replaceCoordinates} then ${input.latitude} else latitude end, longitude=case when ${replaceCoordinates} then ${input.longitude} else longitude end, phone=${phone}, updated_by_user_id=${actor.id}, updated_at=now() where id=${placeId} and status in ('published','unpublished')`;
    if (!result.count)
      throw new PlaceManagementError("Canonical place not found");
    await syncPrimaryLinks(transaction, placeId, input);
    if (input.links) {
      await replaceLabelledLinks(transaction, placeId, input.links, {
        actorId: actor.id,
        share: true,
      });
    }
    await transaction`insert into audit_events (actor_type, actor_user_id, action, target_type, target_id) values ('user', ${actor.id}, 'place.updated', 'place', ${placeId})`;
    return { id: placeId, slug };
  });
}

/** Replaces a canonical place's labelled links, leaving its other fields alone. */
export async function updatePlaceLinks(
  actor: Actor,
  placeId: string,
  rawLinks: unknown,
) {
  requireCapability(actor, "places.manageAny");
  const links = placeLinksSchema.parse(rawLinks);
  await getSqlClient().begin(async (transaction) => {
    // Bumping updated_at marks pending change proposals as stale, since their
    // snapshots include the links.
    const result =
      await transaction`update places set updated_by_user_id=${actor.id}, updated_at=now() where id=${placeId} and status in ('published','unpublished')`;
    if (!result.count)
      throw new PlaceManagementError("Canonical place not found");
    await replaceLabelledLinks(transaction, placeId, links, {
      actorId: actor.id,
      share: true,
    });
    await transaction`insert into audit_events (actor_type, actor_user_id, action, target_type, target_id) values ('user', ${actor.id}, 'place.links_updated', 'place', ${placeId})`;
  });
}

export async function setPlacePublication(
  actor: Actor,
  placeId: string,
  publish: boolean,
) {
  requireCapability(actor, "places.publish");
  await getSqlClient().begin(async (transaction) => {
    const expected = publish ? "unpublished" : "published";
    const next = publish ? "published" : "unpublished";
    if (publish) {
      // A place must be in an active category, not the import placeholder,
      // before the public can see it.
      const [place] = await transaction<{ categoryActive: boolean }[]>`
        select category.is_active as "categoryActive"
          from places p join categories category on category.id = p.category_id
         where p.id = ${placeId}
      `;
      if (place && !place.categoryActive) {
        throw new PlaceCategoryRequiredError();
      }
    }
    const result =
      await transaction`update places set status=${next}, published_by_user_id=${publish ? actor.id : null}, published_at=${publish ? new Date().toISOString() : null}, updated_by_user_id=${actor.id}, updated_at=now() where id=${placeId} and status=${expected}`;
    if (!result.count)
      throw new PlaceManagementError(
        "Place is no longer in the expected publication state",
      );
    if (publish) {
      // Images added while the place was unpublished wait as drafts; they
      // go public with the place, as they do when a submission is approved.
      // Images attached to a change proposal wait for that proposal.
      await transaction`
        update media set status = 'published', updated_at = now()
         where place_id = ${placeId} and status = 'draft' and proposal_id is null
      `;
    }
    await transaction`insert into audit_events (actor_type, actor_user_id, action, target_type, target_id) values ('user', ${actor.id}, ${publish ? "place.republished" : "place.unpublished"}, 'place', ${placeId})`;
  });
}
