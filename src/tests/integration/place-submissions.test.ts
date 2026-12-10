import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ZodError } from "zod";

import { getSqlClient } from "@/db/client";
import { AuthorizationError, type Actor } from "@/features/auth/permissions";
import {
  createPlaceDraft,
  getOwnSubmission,
  getPlaceProvenance,
  isSafePublicHttpsUrl,
  listOwnSubmissions,
  PlaceSubmissionError,
  updatePlaceDraft,
  updatePlaceProvenance,
} from "@/features/places/server/submissions";

import {
  createTestCity,
  createTestUser,
  seededTaxonomy,
} from "../factories/database";

const sql = getSqlClient();
const createdPlaceIds: string[] = [];
let cityId: string;
let actor: Actor;
let otherActor: Actor;

describe("place submission lifecycle", () => {
  beforeAll(async () => {
    const user = await createTestUser(sql, "Submission Owner");
    const other = await createTestUser(sql, "Other Submission User");
    const city = await createTestCity(sql);
    actor = { id: user.id, role: "user" };
    otherActor = { id: other.id, role: "user" };
    cityId = city.id;
  });

  afterAll(async () => {
    if (createdPlaceIds.length) {
      await sql`delete from audit_events where target_type = 'place' and target_id in ${sql(createdPlaceIds)}`;
      await sql`delete from places where id in ${sql(createdPlaceIds)}`;
    }
    if (cityId) await sql`delete from cities where id = ${cityId}`;
    if (actor?.id && otherActor?.id) {
      await sql`delete from "user" where id in ${sql([actor.id, otherActor.id])}`;
    }
    await sql.end();
  });

  test("saves an incomplete private draft with separate provenance", async () => {
    const draft = await createPlaceDraft(
      actor,
      {
        name: "  A   Future Place  ",
        sourceName: "A trusted friend",
        submissionNotes: "  Keep this context private.  ",
      },
      "draft",
    );
    createdPlaceIds.push(draft.id);

    const detail = await getOwnSubmission(actor, draft.id);
    expect(detail).toMatchObject({
      name: "A Future Place",
      sourceName: "A trusted friend",
      status: "draft",
      submissionNotes: "Keep this context private.",
    });
    await expect(getOwnSubmission(otherActor, draft.id)).resolves.toBeNull();
  });

  test("requires identity and classification before submission", async () => {
    await expect(
      createPlaceDraft(actor, { name: "Incomplete" }, "submit"),
    ).rejects.toMatchObject<Partial<PlaceSubmissionError>>({
      field: "cityId",
      name: "PlaceSubmissionError",
    });
  });

  test("lets only the owner update and submit a private draft", async () => {
    const draft = await createPlaceDraft(
      actor,
      { name: "Draft to refine" },
      "draft",
    );
    createdPlaceIds.push(draft.id);

    await expect(
      updatePlaceDraft(
        otherActor,
        draft.id,
        { name: "Not the owner" },
        "draft",
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);

    await updatePlaceDraft(
      actor,
      draft.id,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        name: "Refined draft",
        sourceName: "Trusted traveler",
      },
      "draft",
    );
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      name: "Refined draft",
      sourceName: "Trusted traveler",
      status: "draft",
    });

    await updatePlaceDraft(
      actor,
      draft.id,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        name: "Refined draft",
        sourceName: "Trusted traveler",
      },
      "submit",
    );
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      status: "pending_review",
    });
  });

  test("lets the owner edit a submission until it is reviewed", async () => {
    const complete = {
      categoryId: seededTaxonomy.categories.restaurant,
      cityId,
      name: "Pending place",
    };
    const submitted = await createPlaceDraft(actor, complete, "submit");
    createdPlaceIds.push(submitted.id);
    await sql`update places set submitted_at = '2026-01-01T00:00:00Z' where id = ${submitted.id}`;

    const edited = await updatePlaceDraft(
      actor,
      submitted.id,
      { ...complete, name: "Pending place, corrected" },
      "submit",
    );
    expect(edited).toMatchObject({
      status: "pending_review",
      wasPending: true,
    });
    const [queued] = await sql<{ name: string; submittedAt: string }[]>`
      select name, submitted_at::text as "submittedAt" from places where id = ${submitted.id}
    `;
    // Editing keeps the submission's place in the review queue.
    expect(queued).toEqual({
      name: "Pending place, corrected",
      submittedAt: "2026-01-01 00:00:00+00",
    });

    await expect(
      updatePlaceDraft(otherActor, submitted.id, complete, "submit"),
    ).rejects.toBeInstanceOf(AuthorizationError);

    await updatePlaceDraft(actor, submitted.id, complete, "draft");
    expect(await getOwnSubmission(actor, submitted.id)).toMatchObject({
      status: "draft",
    });

    await sql`update places set status = 'published', slug = ${`approved-${randomUUID()}`} where id = ${submitted.id}`;
    await expect(
      updatePlaceDraft(actor, submitted.id, { name: "Too late" }, "draft"),
    ).rejects.toBeInstanceOf(PlaceSubmissionError);
  });

  test("lets the owner and administrators edit how a place was found after approval", async () => {
    const submitted = await createPlaceDraft(
      actor,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        name: "Approved place",
        sourceName: "A friend",
      },
      "submit",
    );
    createdPlaceIds.push(submitted.id);
    await sql`update places set status = 'published', slug = ${`approved-${randomUUID()}`} where id = ${submitted.id}`;

    await updatePlaceProvenance(actor, submitted.id, {
      recommendedOn: "2007-05-01",
      sourceName: "Food & Wine",
      sourceUrl: "example.com/story",
    });
    expect(await getOwnSubmission(actor, submitted.id)).toMatchObject({
      recommendedOn: "2007-05-01",
      sourceName: "Food & Wine",
      sourceUrl: "https://example.com/story",
      status: "published",
    });

    await expect(
      updatePlaceProvenance(otherActor, submitted.id, { sourceName: "Nope" }),
    ).rejects.toBeInstanceOf(AuthorizationError);

    const admin: Actor = { id: otherActor.id, role: "admin" };
    await updatePlaceProvenance(admin, submitted.id, { sourceName: "Walk-by" });
    expect(await getPlaceProvenance(admin, submitted.id)).toEqual({
      recommendedOn: null,
      sourceName: "Walk-by",
      sourceUrl: null,
      submissionNotes: null,
    });

    // A place with no provenance yet, such as one an admin added, gets one.
    await sql`delete from place_submission_provenance where place_id = ${submitted.id}`;
    await updatePlaceProvenance(admin, submitted.id, {
      sourceName: "Drive-by",
    });
    expect(await getPlaceProvenance(admin, submitted.id)).toMatchObject({
      sourceName: "Drive-by",
    });

    const [audit] = await sql<{ count: number }[]>`
      select count(*)::int as count from audit_events
       where target_id = ${submitted.id} and action = 'place.provenance_updated'
    `;
    expect(audit?.count).toBe(3);
  });

  test("keeps the entered recommendation date when a draft is updated", async () => {
    const draft = await createPlaceDraft(
      actor,
      { name: "Dated Draft", recommendedOn: "2026-10-15" },
      "draft",
    );
    createdPlaceIds.push(draft.id);
    await updatePlaceDraft(
      actor,
      draft.id,
      { name: "Dated Draft Renamed", recommendedOn: "2026-10-15" },
      "draft",
    );
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      recommendedOn: "2026-10-15",
    });

    await updatePlaceDraft(actor, draft.id, { name: "Undated Draft" }, "draft");
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      recommendedOn: null,
    });

    await expect(
      updatePlaceDraft(
        actor,
        draft.id,
        { name: "Bad Date", recommendedOn: "2026-02-30" },
        "draft",
      ),
    ).rejects.toBeInstanceOf(ZodError);
  });

  test("submits a complete place and records an audit event", async () => {
    const submitted = await createPlaceDraft(
      actor,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        description: "A place ready for administrator review.",
        name: `Submitted Place ${randomUUID()}`,
        recommendedOn: "2026-11-02",
        sourceUrl: "https://example.com/travel/story",
      },
      "submit",
    );
    createdPlaceIds.push(submitted.id);

    const [stored] = await sql<
      {
        action: string;
        recommendedOn: string;
        status: string;
        submitted_at: string | null;
      }[]
    >`
      select p.status,
             p.submitted_at::text,
             provenance.recommended_on::text as "recommendedOn",
             ae.action
        from places p
        join place_submission_provenance provenance on provenance.place_id = p.id
        join audit_events ae on ae.target_id = p.id::text and ae.target_type = 'place'
       where p.id = ${submitted.id}
    `;
    expect(stored?.status).toBe("pending_review");
    expect(stored?.submitted_at).not.toBeNull();
    expect(stored?.recommendedOn).toBe("2026-11-02");
    expect(stored?.action).toBe("place.submitted");

    const owned = await listOwnSubmissions(actor);
    expect(owned.map(({ id }) => id)).toContain(submitted.id);
    const other = await listOwnSubmissions(otherActor);
    expect(other.map(({ id }) => id)).not.toContain(submitted.id);
  });

  test("rejects inactive taxonomy selected by a manipulated client", async () => {
    await sql`update cities set is_active = false where id = ${cityId}`;
    await expect(
      createPlaceDraft(
        actor,
        {
          categoryId: seededTaxonomy.categories.restaurant,
          cityId,
          name: "Unavailable City Place",
        },
        "submit",
      ),
    ).rejects.toMatchObject<Partial<PlaceSubmissionError>>({ field: "cityId" });
    await sql`update cities set is_active = true where id = ${cityId}`;
  });

  test("saves a submission's website and profile pages", async () => {
    const draft = await createPlaceDraft(
      actor,
      {
        instagram: "instagram.com/example",
        name: "Linked draft",
        officialWebsite: "www.example.com",
      },
      "draft",
    );
    createdPlaceIds.push(draft.id);
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      facebook: null,
      instagram: "https://instagram.com/example",
      officialWebsite: "https://www.example.com",
    });

    await updatePlaceDraft(
      actor,
      draft.id,
      { name: "Linked draft", yelp: "www.yelp.com/biz/example" },
      "draft",
    );
    expect(await getOwnSubmission(actor, draft.id)).toMatchObject({
      instagram: null,
      officialWebsite: null,
      yelp: "https://www.yelp.com/biz/example",
    });

    await expect(
      createPlaceDraft(
        actor,
        { name: "Wrong site", yelp: "www.example.com/biz" },
        "draft",
      ),
    ).rejects.toBeInstanceOf(ZodError);
  });

  test("accepts only public HTTPS provenance URLs", () => {
    expect(isSafePublicHttpsUrl("https://example.com/place")).toBe(true);
    expect(isSafePublicHttpsUrl("http://example.com/place")).toBe(false);
    expect(isSafePublicHttpsUrl("https://user:secret@example.com")).toBe(false);
    expect(isSafePublicHttpsUrl("https://127.0.0.1/private")).toBe(false);
    expect(isSafePublicHttpsUrl("https://192.168.1.4/private")).toBe(false);
    expect(isSafePublicHttpsUrl("https://localhost/private")).toBe(false);
  });
});
