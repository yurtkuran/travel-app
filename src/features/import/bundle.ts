import { z } from "zod";

import { recommendationSourceTypes } from "@/features/places/server/submissions";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
const rating = z.number().int().min(1).max(5);
const isoDate = z.iso.date();

/**
 * One place to import. Cities and categories are named rather than given as
 * ids, so a bundle can be written without access to the database.
 */
const bundlePlaceSchema = z.object({
  /** The caller's own identifier, such as "legacy:1342"; echoed in results. */
  ref: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(160),
  city: z.object({
    name: z.string().trim().min(1).max(160),
    region: text(160),
    /** ISO 3166-1 alpha-2, such as "US". */
    countryCode: z
      .string()
      .trim()
      .length(2)
      .transform((value) => value.toUpperCase()),
  }),
  /** A category's name or slug, such as "Restaurant". */
  category: z.string().trim().min(1).max(100),
  typeLabel: text(120),
  description: text(5000),
  streetAddress: text(200),
  addressLine2: text(120),
  postalCode: text(32),
  phone: text(50),
  officialWebsite: text(2048),
  /** Other links; each needs a label such as "TripAdvisor". */
  links: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(40),
        title: text(160),
        url: z.string().trim().min(1).max(2048),
      }),
    )
    .default([]),
  /** Where the place was recommended; kept private, like a submission's. */
  source: z
    .object({
      type: z.enum(recommendationSourceTypes),
      name: text(160),
      url: text(2048),
      recommendedOn: isoDate.nullish().transform((value) => value || null),
      notes: text(2000),
    })
    .nullish()
    .transform((value) => value ?? null),
  /** The importing admin's own visits, with ratings keyed by dimension. */
  visits: z
    .array(
      z.object({
        visitedOn: isoDate,
        overallRating: rating,
        /** Keyed by rating dimension key: "food", "service", "atmosphere". */
        ratings: z.record(z.string(), rating).default({}),
        notes: text(5000),
      }),
    )
    .default([]),
  /** Card image files, relative to the bundle file or absolute. */
  businessCards: z
    .array(z.object({ path: z.string().trim().min(1) }))
    .default([]),
});

export const importBundleSchema = z.object({
  version: z.literal(1),
  places: z.array(bundlePlaceSchema).min(1).max(500),
});

export type ImportBundle = z.output<typeof importBundleSchema>;
export type ImportBundlePlace = ImportBundle["places"][number];
