import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import sharp from "sharp";

import { GET as getMediaRoute } from "@/app/media/[...key]/route";
import { getSqlClient } from "@/db/client";
import type { Actor } from "@/features/auth/permissions";
import { mediaPolicy, MediaValidationError } from "@/features/media/policy";
import {
  deletePlaceMedia,
  listPlaceMedia,
  mediaVisibility,
  reorderPlaceMedia,
  replacePlaceMedia,
  updatePlaceMediaDetails,
  uploadPlaceMedia,
} from "@/features/media/server/media";
import { setPlacePublication } from "@/features/places/server/management";
import { createPlaceDraft } from "@/features/places/server/submissions";
import {
  createTestCity,
  createTestPlace,
  createTestUser,
  seededTaxonomy,
} from "../factories/database";

// The media route asks for the viewer only for unpublished images; these
// tests request them anonymously.
vi.mock("@/features/auth/server/session", () => ({
  getCurrentSession: async () => null,
}));

const sql = getSqlClient();
let admin: Actor;
let cityId: string;
let placeId: string;
let user: Actor;

async function image(red: number) {
  return sharp({
    create: {
      background: { alpha: 1, b: 20, g: 40, r: red },
      channels: 4,
      height: 720,
      width: 960,
    },
  })
    .png()
    .toBuffer();
}

const mediaResponse = (storageKey: string) =>
  getMediaRoute(new Request(`http://localhost/media/${storageKey}`), {
    params: Promise.resolve({ key: storageKey.split("/") }),
  });

describe("place media lifecycle", () => {
  beforeAll(async () => {
    const adminUser = await createTestUser(sql, "Media Admin");
    const normalUser = await createTestUser(sql, "Media User");
    const city = await createTestCity(sql);
    const place = await createTestPlace(sql, {
      cityId: city.id,
      createdByUserId: adminUser.id,
    });
    admin = { id: adminUser.id, role: "admin" };
    user = { id: normalUser.id, role: "user" };
    cityId = city.id;
    placeId = place.id;
  });
  afterAll(async () => {
    for (const item of await listPlaceMedia(placeId, "all"))
      await deletePlaceMedia(admin, placeId, item.id);
    await sql`delete from audit_events where target_type='media'`;
    await sql`delete from places where id=${placeId}`;
    await sql`delete from cities where id=${cityId}`;
    await sql`delete from "user" where id in ${sql([admin.id, user.id])}`;
    await sql.end();
  });

  test("rejects invalid content and missing accessible text", async () => {
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "Not an image",
        caption: "",
        contents: Buffer.from("not an image"),
        isDecorative: false,
        mimeType: "image/png",
      }),
    ).rejects.toBeInstanceOf(MediaValidationError);
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "",
        caption: "",
        contents: await image(100),
        isDecorative: false,
        mimeType: "image/png",
      }),
    ).rejects.toBeInstanceOf(MediaValidationError);
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "A decorative border",
        caption: "",
        contents: await image(100),
        isDecorative: true,
        mimeType: "image/png",
      }),
    ).rejects.toThrow("A decorative image cannot have alternative text");
  });
  test("rejects oversized, unsupported, and misleading image uploads", async () => {
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "Oversized image",
        caption: "",
        contents: Buffer.alloc(mediaPolicy.maximumBytes + 1),
        isDecorative: false,
        mimeType: "image/png",
      }),
    ).rejects.toThrow("Image must be 10 MB or smaller");

    const validPng = await image(110);
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "Unsupported declared type",
        caption: "",
        contents: validPng,
        isDecorative: false,
        mimeType: "image/gif",
      }),
    ).rejects.toThrow("Upload a JPEG, PNG, or WebP image");

    const gifDisguisedAsPng = await sharp(validPng).gif().toBuffer();
    await expect(
      uploadPlaceMedia(admin, placeId, {
        altText: "Misleading image type",
        caption: "",
        contents: gifDisguisedAsPng,
        isDecorative: false,
        mimeType: "image/png",
      }),
    ).rejects.toBeInstanceOf(MediaValidationError);
    expect(await listPlaceMedia(placeId, "all")).toHaveLength(0);
  });
  test("does not let a user manage a published canonical place", async () => {
    await expect(
      uploadPlaceMedia(user, placeId, {
        altText: "Test",
        caption: "",
        contents: await image(120),
        isDecorative: false,
        mimeType: "image/png",
      }),
    ).rejects.toBeInstanceOf(MediaValidationError);
  });
  test("creates optimized display and thumbnail variants", async () => {
    await uploadPlaceMedia(admin, placeId, {
      altText: "A red test rectangle",
      caption: "Test caption",
      contents: await image(200),
      isDecorative: false,
      mimeType: "image/png",
    });
    const [item] = await listPlaceMedia(placeId, "all");
    expect(item).toMatchObject({
      altText: "A red test rectangle",
      caption: "Test caption",
      width: 960,
      height: 720,
    });
  });
  test("edits the caption and accessible text without changing the file", async () => {
    const [item] = await listPlaceMedia(placeId, "all");
    await updatePlaceMediaDetails(admin, placeId, item!.id, {
      altText: "",
      caption: "  New caption ",
      isDecorative: true,
    });
    expect((await listPlaceMedia(placeId, "all"))[0]).toMatchObject({
      altText: null,
      caption: "New caption",
      isDecorative: true,
      storageKey: item!.storageKey,
    });
    await expect(
      updatePlaceMediaDetails(admin, placeId, item!.id, {
        altText: "",
        caption: "",
        isDecorative: false,
      }),
    ).rejects.toThrow("Alternative text is required");
    await expect(
      updatePlaceMediaDetails(admin, placeId, item!.id, {
        altText: "Both",
        caption: "",
        isDecorative: true,
      }),
    ).rejects.toThrow("A decorative image cannot have alternative text");
    await expect(
      updatePlaceMediaDetails(user, placeId, item!.id, {
        altText: "Not allowed",
        caption: "",
        isDecorative: false,
      }),
    ).rejects.toBeInstanceOf(MediaValidationError);
    await updatePlaceMediaDetails(admin, placeId, item!.id, {
      altText: "A red test rectangle",
      caption: "Test caption",
      isDecorative: false,
    });
  });
  test("serves only media belonging to a published place", async () => {
    const [item] = await listPlaceMedia(placeId, "all");
    expect(item).toBeDefined();
    expect((await mediaResponse(item!.storageKey)).status).toBe(200);
    expect(
      (await mediaResponse(item!.storageKey.replace("display", "thumbnail")))
        .status,
    ).toBe(200);

    await sql`update media set status = 'draft' where id = ${item!.id}`;
    expect((await mediaResponse(item!.storageKey)).status).toBe(404);
    await sql`update media set status = 'published' where id = ${item!.id}`;

    await setPlacePublication(admin, placeId, false);
    expect((await mediaResponse(item!.storageKey)).status).toBe(404);
    await setPlacePublication(admin, placeId, true);

    expect((await mediaResponse("../../private.webp")).status).toBe(404);
  });
  test("lets a submitter add images until review and keeps them private", async () => {
    const other: Actor = { id: admin.id, role: "user" };
    const draft = await createPlaceDraft(
      user,
      {
        categoryId: seededTaxonomy.categories.restaurant,
        cityId,
        name: "Image draft",
      },
      "draft",
    );
    try {
      await uploadPlaceMedia(user, draft.id, {
        altText: "The storefront",
        caption: "",
        contents: await image(120),
        isDecorative: false,
        mimeType: "image/png",
      });
      await sql`update places set status = 'pending_review' where id = ${draft.id}`;
      await uploadPlaceMedia(user, draft.id, {
        altText: "",
        caption: "",
        contents: await image(140),
        isDecorative: true,
        mimeType: "image/png",
      });
      const items = await listPlaceMedia(draft.id, "all");
      expect(items).toHaveLength(2);
      const key = items[0]!.storageKey;

      const visibleTo = (actor: Actor | null) =>
        mediaVisibility(key, async () => actor);
      expect(await visibleTo(user)).toBe("private");
      expect(await visibleTo(admin)).toBe("private");
      expect(await visibleTo(other)).toBeNull();
      expect(await visibleTo(null)).toBeNull();
      expect((await mediaResponse(key)).status).toBe(404);

      await sql`update places set status = 'rejected' where id = ${draft.id}`;
      await expect(
        uploadPlaceMedia(user, draft.id, {
          altText: "Too late",
          caption: "",
          contents: await image(160),
          isDecorative: false,
          mimeType: "image/png",
        }),
      ).rejects.toBeInstanceOf(MediaValidationError);
    } finally {
      for (const item of await listPlaceMedia(draft.id, "all"))
        await deletePlaceMedia(admin, draft.id, item.id);
      await sql`delete from audit_events where target_type = 'place' and target_id = ${draft.id}`;
      await sql`delete from places where id = ${draft.id}`;
    }
  });
  test("reorders and deletes media records with their files", async () => {
    await uploadPlaceMedia(admin, placeId, {
      altText: "Second image",
      caption: "",
      contents: await image(220),
      isDecorative: false,
      mimeType: "image/png",
    });
    const before = await listPlaceMedia(placeId, "all");
    expect(before).toHaveLength(2);
    await reorderPlaceMedia(admin, placeId, [before[1]!.id, before[0]!.id]);
    const after = await listPlaceMedia(placeId, "all");
    expect(after[0]?.id).toBe(before[1]?.id);
    const previousKey = after[0]!.storageKey;
    await replacePlaceMedia(
      admin,
      placeId,
      after[0]!.id,
      await image(240),
      "image/png",
    );
    expect((await listPlaceMedia(placeId, "all"))[0]?.storageKey).not.toBe(
      previousKey,
    );
    await deletePlaceMedia(admin, placeId, after[0]!.id);
    expect(await listPlaceMedia(placeId, "all")).toHaveLength(1);
  });
});
