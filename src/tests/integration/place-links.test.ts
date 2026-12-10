import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ZodError } from "zod";

import { getSqlClient } from "@/db/client";
import { AuthorizationError, type Actor } from "@/features/auth/permissions";
import type { PlaceLinkValue } from "@/features/places/links";
import {
  deleteLinkLabel,
  listActiveLinkLabels,
  listManagedLinkLabels,
  PlaceLinkError,
  renameLinkLabel,
  setLinkLabelActive,
} from "@/features/places/server/links";
import {
  createCanonicalPlace,
  getManagedPlace,
  updateCanonicalPlace,
  updatePlaceLinks,
} from "@/features/places/server/management";
import {
  getPublishedPlace,
  getSubmissionForModeration,
  publishSubmission,
} from "@/features/places/server/moderation";
import {
  approveProposal,
  createChangeProposal,
  getProposalForModeration,
  ProposalError,
} from "@/features/places/server/proposals";
import { createPlaceDraft } from "@/features/places/server/submissions";

import {
  createTestCity,
  createTestUser,
  seededTaxonomy,
} from "../factories/database";

const sql = getSqlClient();
let admin: Actor;
let user: Actor;
let cityId: string;
let yelpId: string;
const placeIds: string[] = [];
const proposalIds: string[] = [];
const labelNames: string[] = [];

const uniqueLabel = (prefix: string) => {
  const name = `${prefix} ${randomUUID().slice(0, 8)}`;
  labelNames.push(name);
  return name;
};

const link = (
  values: Partial<PlaceLinkValue> & { url: string },
): PlaceLinkValue => ({ label: null, labelId: null, title: null, ...values });

const placeValues = (name: string, links?: PlaceLinkValue[]) => ({
  addressCity: "",
  addressLine2: "",
  categoryId: seededTaxonomy.categories.restaurant,
  cityId,
  description: "Linked place.",
  links,
  mapListing: "",
  name,
  officialWebsite: "https://example.com",
  phone: "",
  postalCode: "",
  streetAddress: "",
  typeLabel: "",
});

async function labelByName(name: string) {
  const [label] = await sql<{ id: string; name: string }[]>`
    select id, name from link_labels where lower(name) = lower(${name})
  `;
  return label ?? null;
}

describe("place links", () => {
  beforeAll(async () => {
    const [adminUser, normalUser, city] = await Promise.all([
      createTestUser(sql, "Links Admin"),
      createTestUser(sql, "Links User"),
      createTestCity(sql),
    ]);
    admin = { id: adminUser.id, role: "admin" };
    user = { id: normalUser.id, role: "user" };
    cityId = city.id;
    const yelp = await labelByName("Yelp");
    if (!yelp) throw new Error("The Yelp label should be seeded");
    yelpId = yelp.id;
  });

  afterAll(async () => {
    if (proposalIds.length) {
      await sql`delete from place_change_proposals where id in ${sql(proposalIds)}`;
    }
    if (placeIds.length) {
      await sql`delete from places where id in ${sql(placeIds)}`;
    }
    if (labelNames.length) {
      await sql`delete from link_labels where name in ${sql(labelNames)}`;
    }
    await sql`update link_labels set is_active = true where id = ${yelpId}`;
    if (cityId) await sql`delete from cities where id = ${cityId}`;
    if (admin?.id && user?.id) {
      await sql`delete from audit_events where actor_user_id in ${sql([admin.id, user.id])}`;
      await sql`delete from "user" where id in ${sql([admin.id, user.id])}`;
    }
    await sql.end();
  });

  test("seeds the starting labels", async () => {
    const names = (await listActiveLinkLabels()).map(({ name }) => name);
    expect(names).toEqual(
      expect.arrayContaining([
        "Yelp",
        "Blog Post",
        "YouTube",
        "IG Post",
        "FB Post",
      ]),
    );
  });

  test("an administrator's custom label joins the shared list on save", async () => {
    const custom = uniqueLabel("Wine Club");
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Linked ${randomUUID()}`, [
        link({ labelId: yelpId, url: "www.yelp.com/biz/one" }),
        link({
          label: custom,
          title: "Members' tasting room",
          url: "https://example.com/club",
        }),
        link({ labelId: yelpId, url: "https://www.yelp.com/biz/two" }),
      ]),
    );
    placeIds.push(place.id);

    const shared = await labelByName(custom);
    expect(shared).not.toBeNull();
    expect((await listActiveLinkLabels()).map(({ id }) => id)).toContain(
      shared?.id,
    );
    const managed = await getManagedPlace(admin, place.id);
    expect(managed?.officialWebsite).toBe("https://example.com");
    expect(managed?.links).toEqual([
      {
        label: null,
        labelId: yelpId,
        labelName: "Yelp",
        title: null,
        url: "https://www.yelp.com/biz/one",
      },
      {
        label: null,
        labelId: shared?.id,
        labelName: custom,
        title: "Members' tasting room",
        url: "https://example.com/club",
      },
      {
        label: null,
        labelId: yelpId,
        labelName: "Yelp",
        title: null,
        url: "https://www.yelp.com/biz/two",
      },
    ]);
    expect((await getPublishedPlace(place.id))?.links).toHaveLength(3);
  });

  test("reorders and removes links, and keeps them when an edit omits links", async () => {
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Reordered ${randomUUID()}`, [
        link({ labelId: yelpId, url: "https://example.com/first" }),
        link({ labelId: yelpId, url: "https://example.com/second" }),
      ]),
    );
    placeIds.push(place.id);
    await updateCanonicalPlace(
      admin,
      place.id,
      placeValues("Reordered place", [
        link({ labelId: yelpId, url: "https://example.com/second" }),
      ]),
    );
    expect(
      (await getManagedPlace(admin, place.id))?.links.map(({ url }) => url),
    ).toEqual(["https://example.com/second"]);

    await updateCanonicalPlace(admin, place.id, placeValues("Renamed place"));
    expect(
      (await getManagedPlace(admin, place.id))?.links.map(({ url }) => url),
    ).toEqual(["https://example.com/second"]);
  });

  test("saves links separately from the place details", async () => {
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Links only ${randomUUID()}`),
    );
    placeIds.push(place.id);
    await expect(updatePlaceLinks(user, place.id, [])).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    await updatePlaceLinks(admin, place.id, [
      link({ labelId: yelpId, url: "https://example.com/only" }),
    ]);
    const managed = await getManagedPlace(admin, place.id);
    expect(managed?.links.map(({ url }) => url)).toEqual([
      "https://example.com/only",
    ]);
    expect(managed?.officialWebsite).toBe("https://example.com");
    expect(managed?.description).toBe("Linked place.");
    await expect(
      updatePlaceLinks(admin, place.id, [
        link({ labelId: yelpId, url: "ftp://example.com" }),
      ]),
    ).rejects.toBeInstanceOf(ZodError);
    // An http address is upgraded rather than rejected.
    await updatePlaceLinks(admin, place.id, [
      link({ labelId: yelpId, url: "http://example.com/upgraded" }),
    ]);
    expect(
      (await getManagedPlace(admin, place.id))?.links.map(({ url }) => url),
    ).toEqual(["https://example.com/upgraded"]);
  });

  test("stores Yelp and social profile pages once each", async () => {
    const place = await createCanonicalPlace(admin, {
      ...placeValues(`Profiles ${randomUUID()}`, [
        link({ labelId: yelpId, url: "https://example.com/review" }),
      ]),
      facebook: "http://facebook.com/profileplace",
      instagram: "https://www.instagram.com/profileplace",
      yelp: "www.yelp.com/biz/profile-place",
    });
    placeIds.push(place.id);
    const managed = await getManagedPlace(admin, place.id);
    expect(managed).toMatchObject({
      facebook: "https://facebook.com/profileplace",
      instagram: "https://www.instagram.com/profileplace",
      linkedin: null,
      officialWebsite: "https://example.com",
      yelp: "https://www.yelp.com/biz/profile-place",
      youtube: null,
    });
    // Labelled links are kept alongside the profile pages.
    expect(managed?.links.map(({ url }) => url)).toEqual([
      "https://example.com/review",
    ]);
    expect(await getPublishedPlace(place.id)).toMatchObject({
      facebook: "https://facebook.com/profileplace",
      yelp: "https://www.yelp.com/biz/profile-place",
    });

    // Clearing a field removes it; the others stay.
    await updateCanonicalPlace(admin, place.id, {
      ...placeValues(managed!.name),
      instagram: "https://www.instagram.com/profileplace",
      youtube: "youtu.be/abc123",
    });
    expect(await getManagedPlace(admin, place.id)).toMatchObject({
      facebook: null,
      instagram: "https://www.instagram.com/profileplace",
      yelp: null,
      youtube: "https://youtu.be/abc123",
    });
  });

  test("rejects a profile address on the wrong site", async () => {
    for (const values of [
      { yelp: "https://example.com/biz/place" },
      { facebook: "https://yelp.com/biz/place" },
      { instagram: "https://instagram.com.example.com/place" },
      { linkedin: "https://linkedin.example.com/company/place" },
    ]) {
      await expect(
        createCanonicalPlace(admin, {
          ...placeValues(`Wrong site ${randomUUID()}`),
          ...values,
        }),
      ).rejects.toBeInstanceOf(ZodError);
    }
  });

  test("validates link URLs, labels, and the per-place limit", async () => {
    const name = `Invalid ${randomUUID()}`;
    await expect(
      createCanonicalPlace(
        admin,
        placeValues(name, [
          link({ labelId: yelpId, url: "ftp://example.com" }),
        ]),
      ),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      createCanonicalPlace(
        admin,
        placeValues(name, [link({ url: "https://example.com" })]),
      ),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      createCanonicalPlace(
        admin,
        placeValues(
          name,
          Array.from({ length: 21 }, (_, index) =>
            link({ labelId: yelpId, url: `https://example.com/${index}` }),
          ),
        ),
      ),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      createCanonicalPlace(
        admin,
        placeValues(name, [
          link({ labelId: randomUUID(), url: "https://example.com" }),
        ]),
      ),
    ).rejects.toBeInstanceOf(PlaceLinkError);
  });

  test("a contributor's custom label stays private until the submission is published", async () => {
    const custom = uniqueLabel("Podcast");
    const draft = await createPlaceDraft(
      user,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        links: [
          link({ label: "yelp", url: "https://www.yelp.com/biz/submitted" }),
          link({ label: custom, url: "https://example.com/episode" }),
        ],
        name: `Submitted ${randomUUID()}`,
      },
      "submit",
    );
    placeIds.push(draft.id);

    expect(await labelByName(custom)).toBeNull();
    const pending = await getSubmissionForModeration(admin, draft.id);
    expect(pending?.links).toEqual([
      expect.objectContaining({ labelId: yelpId, labelName: "Yelp" }),
      expect.objectContaining({
        label: custom,
        labelId: null,
        labelName: custom,
      }),
    ]);

    await publishSubmission(admin, draft.id);
    const shared = await labelByName(custom);
    expect(shared).not.toBeNull();
    expect((await getPublishedPlace(draft.id))?.links).toEqual([
      expect.objectContaining({ labelId: yelpId }),
      expect.objectContaining({ label: null, labelId: shared?.id }),
    ]);
  });

  test("a proposal can change links and shares its custom label on approval", async () => {
    const custom = uniqueLabel("Newsletter");
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Proposed ${randomUUID()}`, [
        link({ labelId: yelpId, url: "https://example.com/current" }),
      ]),
    );
    placeIds.push(place.id);
    const current = await getManagedPlace(admin, place.id);
    if (!current) throw new Error("Test place not found");
    const unchanged = {
      ...placeValues(current.name, undefined),
      description: current.description ?? "",
    };

    await expect(
      createChangeProposal(user, place.id, unchanged, ""),
    ).rejects.toBeInstanceOf(ProposalError);

    const proposal = await createChangeProposal(
      user,
      place.id,
      {
        ...unchanged,
        links: [
          link({ label: custom, url: "https://example.com/newsletter" }),
          link({ labelId: yelpId, url: "https://example.com/current" }),
        ],
      },
      "",
    );
    proposalIds.push(proposal.id);
    expect(await labelByName(custom)).toBeNull();
    const detail = await getProposalForModeration(admin, proposal.id);
    expect(detail?.current.links.map(({ url }) => url)).toEqual([
      "https://example.com/current",
    ]);
    expect(detail?.proposedLinks.map(({ labelName }) => labelName)).toEqual([
      custom,
      "Yelp",
    ]);

    await approveProposal(admin, proposal.id);
    const shared = await labelByName(custom);
    expect(shared).not.toBeNull();
    expect((await getPublishedPlace(place.id))?.links).toEqual([
      expect.objectContaining({
        labelId: shared?.id,
        url: "https://example.com/newsletter",
      }),
      expect.objectContaining({ labelId: yelpId }),
    ]);
  });

  test("administrators rename and hide labels", async () => {
    const name = uniqueLabel("Rename Me");
    const renamed = uniqueLabel("Renamed");
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Labelled ${randomUUID()}`, [
        link({ label: name, url: "https://example.com/label" }),
      ]),
    );
    placeIds.push(place.id);
    const label = await labelByName(name);
    if (!label) throw new Error("Label not created");

    await expect(
      renameLinkLabel(user, label.id, renamed),
    ).rejects.toBeInstanceOf(AuthorizationError);
    await expect(
      renameLinkLabel(admin, label.id, "YELP"),
    ).rejects.toBeInstanceOf(PlaceLinkError);
    await renameLinkLabel(admin, label.id, renamed);
    expect((await getPublishedPlace(place.id))?.links[0]?.labelName).toBe(
      renamed,
    );

    await setLinkLabelActive(admin, label.id, false);
    expect((await listActiveLinkLabels()).map(({ id }) => id)).not.toContain(
      label.id,
    );
    expect(
      (await listManagedLinkLabels(admin)).find(({ id }) => id === label.id),
    ).toMatchObject({ isActive: false, linkCount: 1 });
    expect((await getPublishedPlace(place.id))?.links[0]?.labelName).toBe(
      renamed,
    );
  });

  test("deletes only labels that nothing uses", async () => {
    const usage = async (id: string) =>
      (await listManagedLinkLabels(admin)).find((label) => label.id === id);

    // A label used by a place link can only be hidden.
    const used = uniqueLabel("Used Label");
    const place = await createCanonicalPlace(
      admin,
      placeValues(`Label Use ${randomUUID()}`, [
        link({ label: used, url: "https://example.com/used" }),
      ]),
    );
    placeIds.push(place.id);
    const usedLabel = (await labelByName(used))!;
    await expect(deleteLinkLabel(admin, usedLabel.id)).rejects.toBeInstanceOf(
      PlaceLinkError,
    );

    // So can a label a pending change proposal uses.
    const spare = uniqueLabel("Spare Label");
    const [spareRow] = await sql<{ id: string }[]>`
      insert into link_labels (name, created_by_user_id) values (${spare}, ${admin.id}) returning id
    `;
    const spareId = spareRow!.id;
    const current = (await getManagedPlace(admin, place.id))!;
    const proposal = await createChangeProposal(
      user,
      place.id,
      {
        ...placeValues(current.name, [
          link({ labelId: spareId, url: "https://example.com/proposed" }),
        ]),
        description: current.description ?? "",
      },
      "",
    );
    proposalIds.push(proposal.id);
    expect(await usage(spareId)).toMatchObject({
      linkCount: 0,
      pendingProposalCount: 1,
    });
    await expect(deleteLinkLabel(admin, spareId)).rejects.toBeInstanceOf(
      PlaceLinkError,
    );

    // Once the proposal is no longer pending, the label can go.
    await sql`update place_change_proposals set status = 'withdrawn' where id = ${proposal.id}`;
    await expect(deleteLinkLabel(user, spareId)).rejects.toBeInstanceOf(
      AuthorizationError,
    );
    await deleteLinkLabel(admin, spareId);
    expect(await labelByName(spare)).toBeNull();
    const [audit] = await sql<{ metadata: { name: string } }[]>`
      select metadata from audit_events
       where action = 'link_label.deleted' and target_id = ${spareId}
    `;
    expect(audit?.metadata).toEqual({ name: spare });
    await sql`delete from audit_events where target_id = ${spareId}`;
  });
});
