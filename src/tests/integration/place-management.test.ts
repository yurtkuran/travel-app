import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ZodError } from "zod";
import { getSqlClient } from "@/db/client";
import { AuthorizationError, type Actor } from "@/features/auth/permissions";
import {
  createCanonicalPlace,
  getManagedPlace,
  listManagedPlaces,
  setPlacePublication,
  updateCanonicalPlace,
} from "@/features/places/server/management";
import { browsePublishedPlaces } from "@/features/places/server/browse";
import { getPublishedPlace } from "@/features/places/server/moderation";
import { saveReview } from "@/features/reviews/server/reviews";
import { createVisit } from "@/features/visits/server/visits";
import {
  createTestCity,
  createTestUser,
  seededTaxonomy,
} from "../factories/database";

const sql = getSqlClient();
let admin: Actor;
let user: Actor;
let cityId: string;
const placeIds: string[] = [];
const values = (name: string) => ({
  addressCity: "",
  addressLine2: "",
  categoryId: seededTaxonomy.categories.restaurant,
  cityId,
  description: "Canonical description.",
  latitude: "",
  longitude: "",
  mapListing: "",
  name,
  officialWebsite: "",
  phone: "",
  postalCode: "",
  streetAddress: "",
  typeLabel: "Restaurant",
});

describe("canonical place administration", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Place Admin");
    const normalUser = await createTestUser(sql, "Place User");
    const city = await createTestCity(sql);
    admin = { id: adminUser.id, role: "admin" };
    user = { id: normalUser.id, role: "user" };
    cityId = city.id;
  });
  afterAll(async () => {
    if (placeIds.length) {
      await sql`delete from audit_events where target_type = 'place' and target_id in ${sql(placeIds)}`;
      await sql`delete from visits where place_id in ${sql(placeIds)}`;
      await sql`delete from reviews where place_id in ${sql(placeIds)}`;
      await sql`delete from places where id in ${sql(placeIds)}`;
    }
    if (cityId) await sql`delete from cities where id=${cityId}`;
    if (admin?.id && user?.id)
      await sql`delete from "user" where id in ${sql([admin.id, user.id])}`;
    await sql.end();
  });

  test("requires place-management capabilities", async () => {
    await expect(
      createCanonicalPlace(user, values("Forbidden Place")),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(listManagedPlaces(user)).rejects.toBeInstanceOf(
      AuthorizationError,
    );
  });
  test("formats US phone numbers on save and keeps others as typed", async () => {
    const phoneOf = async (id: string) =>
      (
        await sql<
          { phone: string | null }[]
        >`select phone from places where id = ${id}`
      )[0]?.phone;
    const us = await createCanonicalPlace(admin, {
      ...values(`US Phone ${randomUUID()}`),
      phone: "866.845.6742",
    });
    placeIds.push(us.id);
    expect(await phoneOf(us.id)).toBe("866-845-6742");
    await updateCanonicalPlace(admin, us.id, {
      ...values(`US Phone ${randomUUID()}`),
      phone: "(707) 963-9999",
    });
    expect(await phoneOf(us.id)).toBe("707-963-9999");

    const [abroad] = await sql<{ id: string }[]>`
      insert into cities (name, region, country, country_code, slug)
      values (${`Paris ${randomUUID()}`}, 'Île-de-France', 'France', 'FR', ${`paris-${randomUUID()}`})
      returning id
    `;
    try {
      const fr = await createCanonicalPlace(admin, {
        ...values(`FR Phone ${randomUUID()}`),
        cityId: abroad!.id,
        phone: "01.42.68.53.00",
      });
      expect(await phoneOf(fr.id)).toBe("01.42.68.53.00");
      await sql`delete from audit_events where target_id = ${fr.id}`;
      await sql`delete from places where id = ${fr.id}`;
    } finally {
      await sql`delete from cities where id = ${abroad!.id}`;
    }
  });
  test("creates and lists a directly published canonical place", async () => {
    const place = await createCanonicalPlace(
      admin,
      values("Direct Admin Place"),
    );
    placeIds.push(place.id);
    expect(await getPublishedPlace(place.id)).toMatchObject({
      name: "Direct Admin Place",
      slug: "direct-admin-place",
    });
    expect(
      (await listManagedPlaces(admin, { q: "Direct Admin" })).items.map(
        ({ id }) => id,
      ),
    ).toContain(place.id);
  });
  test("paginates, filters, sorts, and safely normalizes repository input", async () => {
    const alpha = await createCanonicalPlace(admin, values("Alpha Repository"));
    const omega = await createCanonicalPlace(admin, values("Omega Repository"));
    placeIds.push(alpha.id, omega.id);
    await setPlacePublication(admin, omega.id, false);

    const firstPage = await listManagedPlaces(admin, {
      page: 1,
      pageSize: 1,
      q: "Repository",
      sort: "name",
      status: "all",
    });
    expect(firstPage).toMatchObject({ page: 1, pageSize: 1, total: 2 });
    expect(firstPage.items.map(({ id }) => id)).toEqual([alpha.id]);
    expect(
      (
        await listManagedPlaces(admin, {
          page: 2,
          pageSize: 1,
          q: "Repository",
          sort: "name",
          status: "all",
        })
      ).items.map(({ id }) => id),
    ).toEqual([omega.id]);
    expect(
      (
        await listManagedPlaces(admin, {
          q: "Repository",
          status: "unpublished",
        })
      ).items.map(({ id }) => id),
    ).toEqual([omega.id]);

    // Submissions waiting for review are listed; private drafts are not.
    const pending = await createCanonicalPlace(
      admin,
      values("Pending Repository"),
    );
    const draft = await createCanonicalPlace(admin, values("Draft Repository"));
    placeIds.push(pending.id, draft.id);
    await sql`update places set status = 'pending_review', submitted_at = now() where id = ${pending.id}`;
    await sql`update places set status = 'draft' where id = ${draft.id}`;
    const listed = async (status: "all" | "pending_review") =>
      (
        await listManagedPlaces(admin, {
          q: "Repository",
          sort: "name",
          status,
        })
      ).items.map(({ id }) => id);
    expect(await listed("all")).toEqual([alpha.id, omega.id, pending.id]);
    expect(await listed("pending_review")).toEqual([pending.id]);

    const fallback = await listManagedPlaces(admin, {
      page: "invalid",
      sort: "invalid" as "name",
      status: "invalid" as "all",
    });
    expect(fallback.input).toMatchObject({
      page: 1,
      sort: "recent",
      status: "all",
    });
  });
  test("shows and searches an address city while filing under the browse city", async () => {
    const addressCity = `Yountville ${randomUUID()}`;
    const place = await createCanonicalPlace(admin, {
      ...values("Address City Place"),
      addressCity,
      streetAddress: "6525 Washington Street",
    });
    placeIds.push(place.id);

    const published = await getPublishedPlace(place.id);
    expect(published).toMatchObject({ addressCity });
    expect(published?.addressLocality).toBe(
      `${addressCity}, Test Region, United States`,
    );
    expect(published?.cityLabel).not.toContain(addressCity);
    expect(await getManagedPlace(admin, place.id)).toMatchObject({
      addressCity,
      cityId,
    });

    const results = await browsePublishedPlaces({ q: addressCity });
    expect(results.items.map((item) => item.id)).toEqual([place.id]);

    await updateCanonicalPlace(admin, place.id, {
      ...values("Address City Place"),
      streetAddress: "6525 Washington Street",
    });
    const cleared = await getPublishedPlace(place.id);
    expect(cleared?.addressCity).toBeNull();
    expect(cleared?.addressLocality).toBe(cleared?.cityLabel);
  });
  test("edits canonical fields and maintains a descriptive slug", async () => {
    const place = await createCanonicalPlace(admin, values("Before Edit"));
    placeIds.push(place.id);
    await updateCanonicalPlace(admin, place.id, {
      ...values("After Edit"),
      latitude: "40.712800",
      longitude: "-74.006000",
      mapListing: "https://maps.example.com/after-edit",
      officialWebsite: "https://example.com/after-edit",
      description: "Updated description.",
    });
    expect(await getManagedPlace(admin, place.id)).toMatchObject({
      latitude: "40.712800",
      longitude: "-74.006000",
      mapListing: "https://maps.example.com/after-edit",
      name: "After Edit",
      officialWebsite: "https://example.com/after-edit",
      description: "Updated description.",
      slug: "after-edit",
    });
    expect(await getPublishedPlace(place.id)).toMatchObject({
      latitude: "40.712800",
      longitude: "-74.006000",
      mapListing: "https://maps.example.com/after-edit",
      officialWebsite: "https://example.com/after-edit",
    });
  });
  test("keeps stored coordinates when an edit does not supply them", async () => {
    const place = await createCanonicalPlace(admin, {
      ...values("Pinned Place"),
      latitude: "38.401900",
      longitude: "-122.362000",
    });
    placeIds.push(place.id);
    // Mirrors the admin form, which no longer sends coordinate fields.
    const form: Partial<ReturnType<typeof values>> = values(
      "Pinned Place Renamed",
    );
    delete form.latitude;
    delete form.longitude;
    await updateCanonicalPlace(
      admin,
      place.id,
      form as Parameters<typeof updateCanonicalPlace>[2],
    );
    expect(await getManagedPlace(admin, place.id)).toMatchObject({
      latitude: "38.401900",
      longitude: "-122.362000",
      name: "Pinned Place Renamed",
    });
  });
  test("validates public links and coordinate pairs", async () => {
    await expect(
      createCanonicalPlace(admin, {
        ...values("Unsafe Website"),
        officialWebsite: "http://localhost/private",
      }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      createCanonicalPlace(admin, {
        ...values("Incomplete Coordinates"),
        latitude: "40.7128",
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });
  test("unpublishes immediately while preserving reviews and visits, then republishes", async () => {
    const place = await createCanonicalPlace(admin, values("Lifecycle Place"));
    placeIds.push(place.id);
    await createVisit(user, place.id, {
      notes: "Preserved",
      overallRating: 4,
      ratings: {},
      visitedOn: "2026-10-01",
    });
    await saveReview(user, place.id, {
      overallRating: 5,
      ratings: {},
      text: "Preserved review",
    });
    await setPlacePublication(admin, place.id, false);
    expect(await getPublishedPlace(place.id)).toBeNull();
    const [counts] = await sql<
      { reviews: number; visits: number }[]
    >`select (select count(*)::integer from reviews where place_id=${place.id}) as reviews, (select count(*)::integer from visits where place_id=${place.id}) as visits`;
    expect(counts).toEqual({ reviews: 1, visits: 1 });
    await setPlacePublication(admin, place.id, true);
    expect(await getPublishedPlace(place.id)).toMatchObject({ id: place.id });
  });
});
