import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";
import {
  addBusinessCards,
  deleteBusinessCard,
  listOwnPlaceBusinessCards,
  type NewBusinessCard,
} from "@/features/business-cards/server/cards";
import {
  importBundleSchema,
  type ImportBundlePlace,
} from "@/features/import/bundle";
import { mediaPolicy } from "@/features/media/policy";
import { processImage } from "@/features/media/server/process-image";
import {
  canonicalPlaceSchema,
  createCanonicalPlace,
} from "@/features/places/server/management";
import { placeLinksSchema } from "@/features/places/server/links";
import { placeholderCategory } from "@/features/taxonomy/placeholder";
import { createCity } from "@/features/taxonomy/server/taxonomy";
import { countryNameForCode } from "@/features/taxonomy/countries";
import { createVisit } from "@/features/visits/server/visits";

export interface ImportOptions {
  /** Import a place even when one with the same name exists in its city. */
  allowDuplicates?: boolean;
  /** Where relative card paths start; normally the bundle's folder. */
  baseDirectory: string;
  /** Create cities the bundle names that do not exist yet. */
  createCities?: boolean;
  /** Check everything and report, but write nothing. */
  dryRun?: boolean;
}

export type ImportStatus =
  "created" | "duplicate" | "failed" | "invalid" | "would_create";

export interface ImportResult {
  /** Why the place was not imported, when it was not. */
  errors: string[];
  name: string;
  placeId: string | null;
  ref: string;
  slug: string | null;
  status: ImportStatus;
  /** Things that were adjusted or left out, such as an unused rating. */
  warnings: string[];
}

export interface ImportReport {
  /** Cities created, or that a dry run would create. */
  cities: string[];
  ok: boolean;
  results: ImportResult[];
}

/** Thrown when the bundle file itself is malformed. */
export class ImportBundleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportBundleError";
  }
}

interface CityRow {
  country: string;
  countryCode: string | null;
  id: string;
  name: string;
  region: string | null;
}

interface PlannedPlace {
  businessCards: NewBusinessCard[];
  categoryId: string;
  /** Set for a city that exists; otherwise `cityKey` names one to create. */
  cityId: string | null;
  cityKey: string;
  input: ImportBundlePlace;
  result: ImportResult;
  visits: {
    notes: string | null;
    overallRating: number;
    ratings: Record<string, number>;
    visitedOn: string;
  }[];
}

const lower = (value: string | null | undefined) =>
  (value ?? "").trim().toLocaleLowerCase("en-US");
const cityKeyOf = (city: ImportBundlePlace["city"]) =>
  [lower(city.name), lower(city.region), city.countryCode].join("|");
const cityLabel = (city: ImportBundlePlace["city"]) =>
  [city.name, city.region, city.countryCode].filter(Boolean).join(", ");
const placeholderId = "00000000-0000-4000-8000-000000000000";

const mimeTypes: Record<string, string> = {
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const issues = (error: {
  issues: { message: string; path: PropertyKey[] }[];
}) =>
  error.issues.map(({ message, path: at }) =>
    at.length ? `${at.join(".")}: ${message}` : message,
  );

/**
 * Imports places from a bundle as unpublished drafts, with their links,
 * private source, the admin's own visits, and the admin's business cards.
 * Every place is checked before anything is written; if any place has a
 * problem, nothing is imported.
 */
export async function importPlaces(
  actor: Actor,
  rawBundle: unknown,
  options: ImportOptions,
): Promise<ImportReport> {
  requireCapability(actor, "places.manageAny");
  requireCapability(actor, "places.publish");
  if (options.createCities) requireCapability(actor, "taxonomy.manage");
  const parsed = importBundleSchema.safeParse(rawBundle);
  if (!parsed.success) {
    throw new ImportBundleError(
      `The bundle is not valid:\n${issues(parsed.error).join("\n")}`,
    );
  }

  const sql = getSqlClient();
  const cities = await sql<CityRow[]>`
    select id, name, region, country, country_code as "countryCode"
      from cities where is_active
  `;
  const categories = await sql<{ id: string; name: string; slug: string }[]>`
    select id, name, slug from categories
     where is_active or id = ${placeholderCategory.id}
  `;
  const dimensions = await sql<
    { categoryId: string; id: string; key: string }[]
  >`
    select capability.category_id as "categoryId", dimension.id, dimension.key
      from category_rating_capabilities capability
      join rating_dimensions dimension
        on dimension.id = capability.rating_dimension_id
       and dimension.is_active
     where capability.enabled
  `;
  const knownDimensionKeys = new Set(dimensions.map(({ key }) => key));

  const findCity = (city: ImportBundlePlace["city"]) => {
    const country = countryNameForCode(city.countryCode);
    return cities.find(
      (row) =>
        lower(row.name) === lower(city.name) &&
        lower(row.region) === lower(city.region) &&
        (row.countryCode === city.countryCode ||
          lower(row.country) === lower(country)),
    );
  };

  const citiesToCreate = new Map<string, ImportBundlePlace["city"]>();
  const seen = new Set<string>();
  const planned: PlannedPlace[] = [];

  for (const input of parsed.data.places) {
    const result: ImportResult = {
      errors: [],
      name: input.name,
      placeId: null,
      ref: input.ref,
      slug: null,
      status: options.dryRun ? "would_create" : "created",
      warnings: [],
    };
    const fail = (message: string) => result.errors.push(message);

    const city = findCity(input.city);
    const cityKey = cityKeyOf(input.city);
    if (!city) {
      if (!countryNameForCode(input.city.countryCode)) {
        fail(`Unknown country code ${input.city.countryCode}`);
      } else if (options.createCities) {
        citiesToCreate.set(cityKey, input.city);
      } else {
        fail(
          `City ${cityLabel(input.city)} does not exist; create it first or use --create-cities`,
        );
      }
    }

    const category = categories.find(
      (row) =>
        lower(row.name) === lower(input.category) ||
        lower(row.slug) === lower(input.category),
    );
    if (!category) fail(`Category ${input.category} does not exist`);
    if (category?.id === placeholderCategory.id) {
      result.warnings.push(
        `Placed in ${placeholderCategory.name}; choose a category before publishing`,
      );
    }

    const placeCheck = canonicalPlaceSchema.safeParse({
      addressCity: "",
      addressLine2: input.addressLine2 ?? "",
      categoryId: category?.id ?? placeholderId,
      cityId: city?.id ?? placeholderId,
      description: input.description ?? "",
      name: input.name,
      officialWebsite: input.officialWebsite ?? "",
      phone: input.phone ?? "",
      postalCode: input.postalCode ?? "",
      streetAddress: input.streetAddress ?? "",
      typeLabel: input.typeLabel ?? "",
    });
    if (!placeCheck.success) issues(placeCheck.error).forEach(fail);
    const linkCheck = placeLinksSchema.safeParse(input.links);
    if (!linkCheck.success) {
      issues(linkCheck.error).forEach((message) => fail(`links.${message}`));
    }

    // The same place twice, in the bundle or already in the archive.
    const identity = `${cityKey}|${lower(input.name)}`;
    if (seen.has(identity) && !options.allowDuplicates) {
      fail(
        "The bundle lists this place twice; use --allow-duplicates if both are wanted",
      );
    }
    seen.add(identity);
    if (city && !options.allowDuplicates) {
      const [existing] = await sql<{ id: string; slug: string }[]>`
        select id, slug from places
         where city_id = ${city.id} and lower(name) = ${lower(input.name)}
         limit 1
      `;
      if (existing) {
        result.status = "duplicate";
        result.placeId = existing.id;
        result.slug = existing.slug;
      }
    }

    // Ratings are kept only for dimensions the category uses.
    const allowed = new Map(
      dimensions
        .filter(({ categoryId }) => categoryId === category?.id)
        .map(({ id, key }) => [key, id]),
    );
    const today = new Date().toISOString().slice(0, 10);
    const visits = input.visits.map((visit) => {
      if (visit.visitedOn > today) {
        fail(`Visit date ${visit.visitedOn} is in the future`);
      }
      const ratings: Record<string, number> = {};
      for (const [key, value] of Object.entries(visit.ratings)) {
        const id = allowed.get(key);
        if (id) ratings[id] = value;
        else if (!knownDimensionKeys.has(key)) {
          fail(`Unknown rating ${key}`);
        } else if (category) {
          result.warnings.push(
            `Left out the ${key} rating, which ${category.name} places do not use`,
          );
        }
      }
      return { ...visit, ratings };
    });

    const businessCards: NewBusinessCard[] = [];
    if (input.businessCards.length > mediaPolicy.maximumBusinessCardsPerPlace) {
      fail(
        `At most ${mediaPolicy.maximumBusinessCardsPerPlace} business cards per place`,
      );
    }
    for (const card of input.businessCards) {
      const file = path.resolve(options.baseDirectory, card.path);
      const mimeType = mimeTypes[path.extname(file).toLowerCase()];
      if (!mimeType) {
        fail(`${card.path} is not a JPEG, PNG, or WebP file`);
        continue;
      }
      try {
        const contents = await readFile(file);
        // Decoding now finds a broken image before anything is written.
        await processImage(contents, { thumbnailFit: "inside" });
        businessCards.push({ contents, mimeType });
      } catch (error) {
        fail(
          `${card.path}: ${error instanceof Error ? error.message : "could not be read"}`,
        );
      }
    }

    if (result.errors.length) result.status = "invalid";
    planned.push({
      businessCards,
      categoryId: category?.id ?? placeholderId,
      cityId: city?.id ?? null,
      cityKey,
      input,
      result,
      visits,
    });
  }

  const results = planned.map(({ result }) => result);
  const cityNames = [...citiesToCreate.values()].map(cityLabel);
  if (results.some(({ errors }) => errors.length) || options.dryRun) {
    return {
      cities: cityNames,
      ok: !results.some(({ errors }) => errors.length),
      results,
    };
  }

  const createdCities = new Map<string, string>();
  for (const [key, city] of citiesToCreate) {
    const created = await createCity(actor, {
      countryCode: city.countryCode,
      name: city.name,
      region: city.region ?? "",
    });
    createdCities.set(key, created.id);
  }

  for (const place of planned) {
    if (place.result.status === "duplicate") continue;
    try {
      await importPlace(actor, {
        ...place,
        cityId: place.cityId ?? createdCities.get(place.cityKey)!,
      });
    } catch (error) {
      place.result.status = "failed";
      place.result.errors.push(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  return {
    cities: cityNames,
    ok: !results.some(({ status }) => status === "failed"),
    results,
  };
}

/** Writes one checked place; if a step fails, removes what it wrote. */
async function importPlace(actor: Actor, place: PlannedPlace) {
  const { input, result } = place;
  const created = await createCanonicalPlace(
    actor,
    {
      addressCity: "",
      addressLine2: input.addressLine2 ?? "",
      categoryId: place.categoryId,
      cityId: place.cityId!,
      description: input.description ?? "",
      links: input.links,
      name: input.name,
      officialWebsite: input.officialWebsite ?? "",
      phone: input.phone ?? "",
      postalCode: input.postalCode ?? "",
      streetAddress: input.streetAddress ?? "",
      typeLabel: input.typeLabel ?? "",
    },
    { allowPlaceholderCategory: true, publish: false },
  );
  result.placeId = created.id;
  result.slug = created.slug;

  const sql = getSqlClient();
  try {
    if (input.source) {
      await sql`
        insert into place_submission_provenance (
          place_id, submitter_user_id, source_type, source_name, source_url,
          recommended_on, submission_notes
        ) values (
          ${created.id}, ${actor.id}, ${input.source.type}, ${input.source.name},
          ${input.source.url}, ${input.source.recommendedOn}, ${input.source.notes}
        )
      `;
    }
    for (const visit of place.visits) {
      await createVisit(actor, created.id, {
        notes: visit.notes ?? "",
        overallRating: visit.overallRating,
        ratings: visit.ratings,
        visitedOn: visit.visitedOn,
      });
    }
    if (place.businessCards.length) {
      await addBusinessCards(actor, created.id, place.businessCards);
    }
  } catch (error) {
    for (const card of await listOwnPlaceBusinessCards(actor, created.id)) {
      await deleteBusinessCard(actor, card.id);
    }
    await sql`delete from visits where place_id = ${created.id}`;
    await sql`delete from places where id = ${created.id}`;
    result.placeId = null;
    result.slug = null;
    throw error;
  }
}
