import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { getSqlClient } from "@/db/client";
import type { Actor } from "@/features/auth/permissions";
import {
  deleteBusinessCard,
  listOwnPlaceBusinessCards,
} from "@/features/business-cards/server/cards";
import {
  ImportBundleError,
  importPlaces,
} from "@/features/import/server/import-places";
import {
  createCanonicalPlace,
  listManagedPlaces,
  PlaceCategoryRequiredError,
  setPlacePublication,
  updateCanonicalPlace,
} from "@/features/places/server/management";
import { placeholderCategory } from "@/features/taxonomy/placeholder";
import { listOwnVisits } from "@/features/visits/server/visits";

import { createTestCity, createTestUser } from "../factories/database";

const sql = getSqlClient();
const suffix = randomUUID().slice(0, 8);
let admin: Actor;
let user: Actor;
let cityId: string;
let cityName: string;
let directory: string;
const newCityName = `Import City ${suffix}`;

const existingCity = () => ({
  countryCode: "US",
  name: cityName,
  region: "Test Region",
});

/** A small bundle place in the existing test city. */
const place = (name: string, extra: Record<string, unknown> = {}) => ({
  category: "Restaurant",
  city: existingCity(),
  name,
  ref: `test:${name}`,
  ...extra,
});

async function placesNamed(name: string) {
  return sql<{ id: string; slug: string; status: string }[]>`
    select id, slug, status from places where name = ${name}
  `;
}

describe("importing places from a bundle", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Import Admin");
    const plainUser = await createTestUser(sql, "Import User");
    admin = { id: adminUser.id, role: "admin" };
    user = { id: plainUser.id, role: "user" };
    const city = await createTestCity(sql);
    cityId = city.id;
    const [row] = await sql<{ name: string }[]>`
      select name from cities where id = ${cityId}
    `;
    cityName = row!.name;
    directory = await mkdtemp(path.join(tmpdir(), "traveltrove-import-"));
    for (const [file, width, height] of [
      ["front.png", 700, 400],
      ["back.png", 400, 700],
    ] as const) {
      await writeFile(
        path.join(directory, file),
        await sharp({
          create: {
            background: { alpha: 1, b: 200, g: 200, r: 200 },
            channels: 4,
            height,
            width,
          },
        })
          .png()
          .toBuffer(),
      );
    }
    await writeFile(path.join(directory, "broken.jpg"), "not an image");
  });

  afterAll(async () => {
    const places = await sql<{ id: string }[]>`
      select id from places where name like ${`Imported % ${suffix}`}
    `;
    for (const { id } of places) {
      for (const card of await listOwnPlaceBusinessCards(admin, id)) {
        await deleteBusinessCard(admin, card.id);
      }
    }
    const ids = places.map(({ id }) => id);
    if (ids.length) {
      await sql`delete from visits where place_id in ${sql(ids)}`;
      await sql`delete from audit_events where target_id in ${sql(ids)}`;
      await sql`delete from places where id in ${sql(ids)}`;
    }
    const cities = await sql<{ id: string }[]>`
      select id from cities where id = ${cityId} or name = ${newCityName}
    `;
    await sql`delete from audit_events where target_id in ${sql(cities.map(({ id }) => id))}`;
    await sql`delete from cities where id in ${sql(cities.map(({ id }) => id))}`;
    await sql`delete from "user" where id in ${sql([admin.id, user.id])}`;
    await rm(directory, { force: true, recursive: true });
    await sql.end();
  });

  test("requires an administrator and a well-formed bundle", async () => {
    await expect(
      importPlaces(user, { places: [], version: 1 }, { baseDirectory: "." }),
    ).rejects.toThrow();
    await expect(
      importPlaces(admin, { places: [], version: 2 }, { baseDirectory: "." }),
    ).rejects.toBeInstanceOf(ImportBundleError);
  });

  test("a dry run reports what would happen and writes nothing", async () => {
    const name = `Imported Dry ${suffix}`;
    const report = await importPlaces(
      admin,
      {
        places: [
          place(name),
          place(`Imported Elsewhere ${suffix}`, {
            city: {
              countryCode: "US",
              name: newCityName,
              region: "California",
            },
          }),
        ],
        version: 1,
      },
      { baseDirectory: directory, createCities: true, dryRun: true },
    );
    expect(report.ok).toBe(true);
    expect(report.cities).toEqual([`${newCityName}, California, US`]);
    expect(report.results.map(({ status }) => status)).toEqual([
      "would_create",
      "would_create",
    ]);
    expect(await placesNamed(name)).toEqual([]);
    expect(
      await sql`select id from cities where name = ${newCityName}`,
    ).toHaveLength(0);
  });

  test("one invalid place stops the whole import", async () => {
    const good = `Imported Good ${suffix}`;
    const report = await importPlaces(
      admin,
      {
        places: [
          place(good),
          place(`Imported Bad ${suffix}`, {
            businessCards: [{ path: "broken.jpg" }],
            category: "Nonexistent",
            visits: [
              {
                overallRating: 4,
                ratings: { taste: 3 },
                visitedOn: "2005-06-01",
              },
            ],
          }),
          place(`Imported Nowhere ${suffix}`, {
            city: {
              countryCode: "US",
              name: newCityName,
              region: "California",
            },
          }),
        ],
        version: 1,
      },
      { baseDirectory: directory },
    );
    expect(report.ok).toBe(false);
    const [first, bad, nowhere] = report.results;
    expect(first?.status).toBe("created");
    expect(bad?.status).toBe("invalid");
    expect(bad?.errors.join("\n")).toMatch(/Category Nonexistent/);
    expect(bad?.errors.join("\n")).toMatch(/Unknown rating taste/);
    expect(bad?.errors.join("\n")).toMatch(/broken\.jpg/);
    expect(nowhere?.errors.join("\n")).toMatch(/--create-cities/);
    expect(await placesNamed(good)).toEqual([]);
  });

  test("imports an unpublished place with its links, source, visit, and cards", async () => {
    const name = `Imported Hotel ${suffix}`;
    const bundle = {
      places: [
        place(name, {
          addressLine2: "Btw Park & Madison",
          businessCards: [
            { path: "front.png" },
            { path: path.join(directory, "back.png") },
          ],
          category: "hotels",
          description: "Great atmosphere.",
          links: [
            {
              label: "TripAdvisor",
              url: "https://www.tripadvisor.com/example",
            },
          ],
          officialWebsite: "https://example.com",
          phone: "212-555-0100",
          postalCode: "10003",
          source: {
            name: "Food & Wine",
            recommendedOn: "2007-05-01",
            type: "publication",
          },
          streetAddress: "1 Example Street",
          typeLabel: "Boutique hotel",
          visits: [
            {
              overallRating: 4,
              ratings: { food: 5, service: 3 },
              visitedOn: "2005-06-01",
            },
          ],
        }),
      ],
      version: 1,
    };
    const report = await importPlaces(admin, bundle, {
      baseDirectory: directory,
    });
    expect(report.ok).toBe(true);
    const [result] = report.results;
    expect(result).toMatchObject({ status: "created" });
    // Hotels are rated on service only, so the food rating is left out.
    expect(result?.warnings).toEqual([
      "Left out the food rating, which Hotel places do not use",
    ]);

    const [stored] = await placesNamed(name);
    expect(stored).toMatchObject({
      id: result?.placeId,
      status: "unpublished",
    });
    const [details] = await sql`
      select p.description, p.type_label as "typeLabel", p.phone,
             p.street_address as "streetAddress", p.postal_code as "postalCode",
             prov.source_type as "sourceType", prov.source_name as "sourceName",
             prov.recommended_on::text as "recommendedOn"
        from places p
        join place_submission_provenance prov on prov.place_id = p.id
       where p.id = ${stored!.id}
    `;
    expect(details).toEqual({
      description: "Great atmosphere.",
      phone: "212-555-0100",
      postalCode: "10003",
      recommendedOn: "2007-05-01",
      sourceName: "Food & Wine",
      sourceType: "publication",
      streetAddress: "1 Example Street",
      typeLabel: "Boutique hotel",
    });
    const links = await sql<{ type: string; url: string }[]>`
      select type, url from place_links where place_id = ${stored!.id} order by type
    `;
    expect(links.map(({ url }) => url).sort()).toEqual([
      "https://example.com",
      "https://www.tripadvisor.com/example",
    ]);
    const [visit] = await listOwnVisits(admin, stored!.id);
    expect(visit).toMatchObject({ overallRating: 4, visitedOn: "2005-06-01" });
    expect(visit?.dimensions.map(({ rating }) => rating)).toEqual([3]);
    expect(await listOwnPlaceBusinessCards(admin, stored!.id)).toHaveLength(2);

    // Running the same bundle again finds the place instead of copying it.
    const again = await importPlaces(admin, bundle, {
      baseDirectory: directory,
    });
    expect(again.results[0]).toMatchObject({
      placeId: stored!.id,
      status: "duplicate",
    });
    expect(await placesNamed(name)).toHaveLength(1);
  });

  test("creates missing cities when asked", async () => {
    const name = `Imported Winery ${suffix}`;
    const report = await importPlaces(
      admin,
      {
        places: [
          place(name, {
            city: {
              countryCode: "US",
              name: newCityName,
              region: "California",
            },
          }),
        ],
        version: 1,
      },
      { baseDirectory: directory, createCities: true },
    );
    expect(report).toMatchObject({
      cities: [`${newCityName}, California, US`],
      ok: true,
    });
    const [stored] = await sql<{ city: string }[]>`
      select c.name as city from places p join cities c on c.id = p.city_id
       where p.name = ${name}
    `;
    expect(stored?.city).toBe(newCityName);
  });

  test("places in the placeholder category cannot be published", async () => {
    const name = `Imported Spa ${suffix}`;
    const report = await importPlaces(
      admin,
      { places: [place(name, { category: "Needs category" })], version: 1 },
      { baseDirectory: directory },
    );
    expect(report.ok).toBe(true);
    expect(report.results[0]?.warnings).toEqual([
      "Placed in Needs category; choose a category before publishing",
    ]);
    const placeId = report.results[0]!.placeId!;

    // Only an unpublished place can start in the placeholder.
    await expect(
      createCanonicalPlace(
        admin,
        {
          addressCity: "",
          addressLine2: "",
          categoryId: placeholderCategory.id,
          cityId,
          description: "",
          name: `Imported Published ${suffix}`,
          phone: "",
          postalCode: "",
          streetAddress: "",
          typeLabel: "",
        },
        { allowPlaceholderCategory: true },
      ),
    ).rejects.toThrow("Select an active city and category");

    const needing = await listManagedPlaces(admin, {
      pageSize: 100,
      status: "needs_category",
    });
    expect(needing.items.map(({ id }) => id)).toContain(placeId);
    await expect(
      setPlacePublication(admin, placeId, true),
    ).rejects.toBeInstanceOf(PlaceCategoryRequiredError);

    // Choosing a real category allows publishing.
    await updateCanonicalPlace(admin, placeId, {
      addressCity: "",
      addressLine2: "",
      categoryId: (
        await sql<{ id: string }[]>`
        select id from categories where slug = 'attractions'
      `
      )[0]!.id,
      cityId,
      description: "",
      name,
      phone: "",
      postalCode: "",
      streetAddress: "",
      typeLabel: "",
    });
    await setPlacePublication(admin, placeId, true);
    const [stored] = await placesNamed(name);
    expect(stored?.status).toBe("published");
    expect(
      (
        await listManagedPlaces(admin, {
          pageSize: 100,
          status: "needs_category",
        })
      ).items.map(({ id }) => id),
    ).not.toContain(placeId);
  });
});
