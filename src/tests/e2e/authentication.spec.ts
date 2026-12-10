import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";

import { expect, test } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import sharp from "sharp";

import { getSqlClient } from "@/db/client";
import {
  isSetupTokenUsable,
  provisionUser,
} from "@/features/auth/server/setup-tokens";
import type { Role } from "@/features/auth/permissions";

import { expectNoAccessibilityViolations } from "./accessibility";

const sql = getSqlClient();
const password = "A-strong-browser-password-123!";
const taxonomySuffix = randomUUID();
const taxonomyCityName = `Browser City ${taxonomySuffix}`;
const taxonomyCategoryName = `Browser Category ${taxonomySuffix}`;

async function createCredentialUser(role: Role) {
  const id = `e2e-${role}-${randomUUID()}`;
  const email = `${id}@example.test`;
  const passwordHash = await hashPassword(password);

  await sql.begin(async (transaction) => {
    await transaction`
      insert into "user" (id, name, email, email_verified, role)
      values (${id}, ${role === "admin" ? "Browser Admin" : "Browser User"}, ${email}, true, ${role})
    `;
    await transaction`
      insert into account (id, account_id, provider_id, user_id, password)
      values (${randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
    `;
  });

  return { email, id };
}

async function signIn(page: import("@playwright/test").Page, email: string) {
  await page.goto("/sign-in");
  const signInButton = page.getByRole("button", { name: "Sign in" });
  await expect(signInButton).toBeEnabled({ timeout: 15_000 });
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  const [authResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/sign-in/email",
    ),
    signInButton.click(),
  ]);
  expect(
    authResponse.status(),
    `Sign-in response: ${await authResponse.text()}`,
  ).toBe(200);
  await expect
    .poll(async () =>
      (await page.context().cookies()).some((cookie) =>
        cookie.name.startsWith("traveltrove.session_token"),
      ),
    )
    .toBe(true);
  await expect(page).toHaveURL(/\/my$/);
}

test.describe("authentication boundaries", () => {
  test.describe.configure({ mode: "serial" });

  let admin: { email: string; id: string };
  let administratedUserId: string | undefined;
  let browserSubmissionId: string | undefined;
  let user: { email: string; id: string };
  let setupUserId: string | undefined;

  test.beforeAll(async () => {
    admin = await createCredentialUser("admin");
    user = await createCredentialUser("user");
  });

  test.afterAll(async () => {
    if (browserSubmissionId) {
      const proposals = await sql<{ id: string }[]>`
        select id from place_change_proposals where place_id = ${browserSubmissionId}
      `;
      const media = await sql<{ id: string; storageKey: string }[]>`
        select id, storage_key as "storageKey" from media where place_id = ${browserSubmissionId}
        union all
        select id, storage_key as "storageKey" from visit_photos where place_id = ${browserSubmissionId}
        union all
        select id, storage_key as "storageKey" from business_cards where place_id = ${browserSubmissionId}
      `;
      const mediaRoot = path.resolve(
        process.env.MEDIA_ROOT ?? ".local-data/media",
      );
      await Promise.allSettled(
        media.flatMap(({ storageKey }) =>
          [
            storageKey,
            storageKey.replace(/\/display\.webp$/, "/thumbnail.webp"),
          ].map((key) => rm(path.join(mediaRoot, key), { force: true })),
        ),
      );
      await sql`delete from media where place_id = ${browserSubmissionId}`;
      if (media.length) {
        await sql`delete from audit_events where target_type = 'media' and target_id in ${sql(media.map(({ id }) => id))}`;
      }
      if (proposals.length) {
        await sql`delete from audit_events where target_type = 'proposal' and target_id in ${sql(proposals.map(({ id }) => id))}`;
        await sql`delete from place_change_proposals where id in ${sql(proposals.map(({ id }) => id))}`;
      }
      await sql`delete from audit_events where target_type = 'visit_photo' and target_id in ${sql(media.length ? media.map(({ id }) => id) : [randomUUID()])}`;
      await sql`delete from audit_events where target_type = 'place' and target_id = ${browserSubmissionId}`;
      await sql`delete from visits where place_id = ${browserSubmissionId}`;
      await sql`delete from reviews where place_id = ${browserSubmissionId}`;
      await sql`delete from places where id = ${browserSubmissionId}`;
    }
    const userIds = [
      admin?.id,
      user?.id,
      setupUserId,
      administratedUserId,
    ].filter((value): value is string => Boolean(value));
    if (userIds.length) {
      await sql`delete from "user" where id in ${sql(userIds)}`;
      await sql`delete from audit_events where target_id in ${sql(userIds)}`;
    }
    await sql`
      delete from audit_events
       where target_id in (
         select id::text from cities where name = ${taxonomyCityName}
         union all
         select id::text from categories where name = ${taxonomyCategoryName}
       )
    `;
    await sql`delete from cities where name = ${taxonomyCityName}`;
    await sql`delete from categories where name = ${taxonomyCategoryName}`;
    await sql.end();
  });

  test("redirects a guest from administration to sign in", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fadmin$/);

    const wordmark = page.getByRole("link", { name: "TravelTrove" });
    const email = page.getByLabel("Email address");
    const passwordInput = page.getByLabel("Password", { exact: true });
    const submit = page.getByRole("button", { name: "Sign in" });
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    await page.keyboard.press("Tab");
    await expect(wordmark).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(email).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(passwordInput).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(submit).toBeFocused();

    await expectNoAccessibilityViolations(page);
  });

  test("allows a user into personal activity but returns 403 for administration", async ({
    page,
  }) => {
    await signIn(page, user.email);
    await expect(
      page.getByRole("heading", { name: /welcome, browser user/i }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Add a place" })).toBeVisible();
    await expect(
      page.getByRole("link", { exact: true, name: "Admin" }),
    ).toHaveCount(0);

    await page.goto("/my");
    const skipLink = page.getByRole("link", { name: "Skip to content" });
    await page.keyboard.press("Tab");
    await expect(skipLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();

    // Back past the six personal navigation links to the account menu.
    for (let index = 0; index < 7; index += 1) {
      await page.keyboard.press("Shift+Tab");
    }
    const accountMenu = page.locator("summary");
    await expect(accountMenu).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Account" })).toBeFocused();

    await expectNoAccessibilityViolations(page);

    const response = await page.goto("/admin");
    expect(response?.status()).toBe(403);
    await expect(
      page.getByRole("heading", { name: "Access denied" }),
    ).toBeVisible();
  });

  test("allows an administrator into the protected dashboard", async ({
    page,
  }) => {
    await signIn(page, admin.email);
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Admin dashboard" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { exact: true, name: "Admin" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      page.getByRole("navigation", { name: "Administration navigation" }),
    ).toContainText("Users");
    await expectNoAccessibilityViolations(page);
    const administrationSummary = page.getByRole("region", {
      name: "Administration summary",
    });
    await expect(
      administrationSummary.getByRole("link", {
        name: /pending submissions/i,
      }),
    ).toHaveAttribute("href", "/admin/submissions");
    await expect(
      administrationSummary.getByRole("link", { name: /change proposals/i }),
    ).toHaveAttribute("href", "/admin/proposals");
    await expect(
      administrationSummary.getByRole("link", { name: /hidden reviews/i }),
    ).toHaveAttribute("href", "/admin/reviews");
    await expect(
      page.getByRole("heading", { name: "Needs attention" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recent administrative activity" }),
    ).toBeVisible();

    await page.goto("/admin/places");
    const breadcrumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(
      breadcrumbs.getByRole("link", { name: "Administration" }),
    ).toHaveAttribute("href", "/admin");
    await expect(
      breadcrumbs.getByText("Places", { exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("allows an administrator to create city and category taxonomy", async ({
    page,
  }) => {
    await signIn(page, admin.email);
    // A hydration mismatch makes React rebuild the form, which can wipe
    // fields the test has already filled; fail on it directly instead.
    const hydrationErrors: string[] = [];
    const recordHydrationError = (text: string) => {
      if (/hydrat/i.test(text)) hydrationErrors.push(text);
    };
    page.on("console", (message) => {
      if (message.type() === "error") recordHydrationError(message.text());
    });
    page.on("pageerror", (error) => recordHydrationError(error.message));
    await page.goto("/admin/cities");
    await page.waitForLoadState("networkidle");
    expect(hydrationErrors).toEqual([]);
    await page.getByLabel("City name").fill(taxonomyCityName);
    await page.getByLabel("State", { exact: true }).selectOption("New York");
    await page.getByRole("button", { name: "Add city" }).click();
    await expect(page.getByRole("status")).toContainText(
      `${taxonomyCityName} was created`,
    );
    await expect(
      page.getByText(taxonomyCityName, { exact: true }),
    ).toBeVisible();

    // A label that no link uses can be hidden and deleted from its menu.
    const spareLabel = `Spare Label ${taxonomySuffix.slice(0, 8)}`;
    await sql`insert into link_labels (name) values (${spareLabel})`;
    await page.goto("/admin/link-labels");
    const spareMenu = page.getByRole("button", {
      name: `More actions for ${spareLabel}`,
    });
    // Hiding takes effect straight from the menu.
    await spareMenu.click();
    await page.getByRole("menuitem", { name: "Hide" }).click();
    await expect(page).toHaveURL(/updated=hidden$/);
    await expect(
      page.getByRole("row", { name: new RegExp(spareLabel) }),
    ).toContainText("Hidden");
    await spareMenu.click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: `Delete ${spareLabel}?` })
      .getByRole("button", { name: "Delete label" })
      .click();
    await expect(page).toHaveURL(/updated=deleted$/);
    await expect(page.getByRole("status")).toContainText("Label deleted.");
    await expect(page.getByRole("cell", { name: spareLabel })).toHaveCount(0);

    // A misspelled city is corrected from its edit page.
    const typoCity = `Sobona ${taxonomySuffix.slice(0, 8)}`;
    const fixedCity = `Sonoma ${taxonomySuffix.slice(0, 8)}`;
    const [typoCityRow] = await sql<{ id: string }[]>`
      insert into cities (name, region, country, country_code, slug)
      values (${typoCity}, 'California', 'United States', 'US', ${`sobona-${taxonomySuffix}`})
      returning id
    `;
    const typoCityId = typoCityRow!.id;
    try {
      await page.goto(`/admin/cities?q=${encodeURIComponent(typoCity)}`);
      await page.getByRole("link", { name: `Edit ${typoCity}` }).click();
      await expect(page.getByLabel("State", { exact: true })).toHaveValue(
        "California",
      );
      await page.getByLabel("City name").fill(fixedCity);
      await page.getByRole("button", { name: "Save city" }).click();
      await expect(page.getByRole("status")).toContainText(
        `${fixedCity} was saved`,
      );
      await expect(
        page.getByRole("heading", { level: 1, name: fixedCity }),
      ).toBeVisible();
      // The form keeps the saved country and state after saving.
      await expect(page.getByLabel("Country")).toHaveValue("US");
      await expect(page.getByLabel("State", { exact: true })).toHaveValue(
        "California",
      );
      await page.goto(`/admin/cities?q=${encodeURIComponent(fixedCity)}`);
      await expect(
        page.getByText(
          `sonoma-${taxonomySuffix.slice(0, 8)}-california-united-states`,
        ),
      ).toBeVisible();
    } finally {
      await sql`delete from audit_events where target_id = ${typoCityId}`;
      await sql`delete from cities where id = ${typoCityId}`;
    }

    await page.goto("/admin/categories");
    await page.getByLabel("Category name").fill(taxonomyCategoryName);
    await page
      .getByLabel("Description")
      .fill("A category created by the browser workflow.");
    await page.getByLabel("Atmosphere").check();
    await page.getByLabel("Service").check();
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("status")).toContainText(
      `${taxonomyCategoryName} was created`,
    );
    await expect(
      page.getByRole("cell", { name: new RegExp(taxonomyCategoryName) }),
    ).toBeVisible();
    const categoryRow = page
      .getByRole("row")
      .filter({ hasText: taxonomyCategoryName });
    await expect(
      categoryRow.getByRole("cell", {
        exact: true,
        name: "Atmosphere, Service",
      }),
    ).toBeVisible();
  });

  test("allows a user to submit a place with private provenance", async ({
    page,
  }) => {
    const placeName = `Browser Place ${taxonomySuffix}`;
    await signIn(page, user.email);
    await page.goto("/my/submissions/new");
    const localToday = await page.evaluate(() => {
      const today = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    });
    await expect(page.getByLabel("Date recommended")).toHaveValue(localToday);
    await page.getByLabel("Place name").fill(placeName);
    await page
      .getByLabel("Source", { exact: true })
      .fill("Browser Travel Journal");
    await page
      .getByLabel("Source URL")
      .fill("https://example.com/browser-travel-journal");
    await page
      .getByLabel("Submission notes")
      .fill("Private provenance for the submitter and administrators.");
    await page
      .getByLabel("Official website")
      .fill("www.example.com/browser-place");
    await page.getByLabel("Add images (optional)").setInputFiles({
      buffer: await sharp({
        create: {
          background: { alpha: 1, b: 60, g: 120, r: 200 },
          channels: 4,
          height: 480,
          width: 640,
        },
      })
        .png()
        .toBuffer(),
      mimeType: "image/png",
      name: "submission.png",
    });
    await page
      .getByLabel("Alternative text", { exact: true })
      .fill("The browser place sign");
    await page.getByRole("button", { name: "Save draft" }).click();

    await expect(page).toHaveURL(
      /\/my\/submissions\/[0-9a-f-]+\?created=draft$/,
    );
    browserSubmissionId = new URL(page.url()).pathname.split("/").at(-1);
    await expect(page.getByRole("status")).toContainText(
      "private draft was saved",
    );
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Official website" }),
    ).toHaveAttribute("href", "https://www.example.com/browser-place");
    // The unpublished image is served privately to its submitter.
    const submittedImage = page.getByRole("img", {
      name: "The browser place sign",
    });
    await expect(submittedImage).toBeVisible();
    const imageSource = await submittedImage.getAttribute("src");
    expect((await page.request.get(imageSource!)).status()).toBe(200);
    await page.getByRole("link", { name: "Edit draft" }).click();
    await expect(page).toHaveURL(/\?edit=true$/);
    await expect(page.getByLabel("Source", { exact: true })).toHaveValue(
      "Browser Travel Journal",
    );
    await page
      .getByLabel("Description", { exact: true })
      .fill("A change that has not been saved yet.");
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("unsaved changes");
      await dialog.dismiss();
    });
    await page.getByRole("link", { name: "Cancel editing" }).click();
    await expect(page).toHaveURL(/\?edit=true$/);
    await expect(page.getByLabel("Description", { exact: true })).toHaveValue(
      "A change that has not been saved yet.",
    );
    await page.getByLabel("City", { exact: true }).selectOption({
      label: `${taxonomyCityName}, New York, United States`,
    });
    await page
      .getByLabel("Category", { exact: true })
      .selectOption({ label: taxonomyCategoryName });
    await page.getByLabel("Type or cuisine").fill("Browser-tested place");
    await page
      .getByLabel("Description", { exact: true })
      .fill("A place submitted through the complete browser workflow.");
    await page.getByRole("button", { name: "Submit for review" }).click();

    await expect(page).toHaveURL(
      /\/my\/submissions\/[0-9a-f-]+\?updated=submitted$/,
    );
    await expect(page.getByRole("status")).toContainText(
      "submitted for administrative review",
    );
    await expect(page.getByRole("heading", { name: placeName })).toBeVisible();
    await expect(
      page.getByText("Pending review", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Browser Travel Journal")).toBeVisible();
    await expect(
      page.getByText("Visible only to you and administrators."),
    ).toBeVisible();

    // A pending submission can still be corrected without leaving the queue.
    await page.getByRole("link", { name: "Edit submission" }).click();
    await page.getByLabel("Postal code").fill("10014");
    await page.getByLabel("Remove image 1").check();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\?updated=pending$/);
    await expect(page.getByRole("status")).toContainText(
      "still waiting for review",
    );
    await expect(
      page.getByText("Pending review", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("10014", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("img", { name: "The browser place sign" }),
    ).toHaveCount(0);
  });

  test("allows an administrator to publish without exposing provenance", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    await signIn(page, admin.email);
    await page.goto(`/admin/submissions/${browserSubmissionId}`);
    await expect(
      page.getByRole("heading", { name: `Browser Place ${taxonomySuffix}` }),
    ).toBeVisible();
    await expect(page.getByText("Browser Travel Journal")).toBeVisible();
    await expect(
      page.getByText(
        "Private provenance for the submitter and administrators.",
      ),
    ).toBeVisible();

    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page).toHaveURL(/\/places\/[0-9a-f-]+\/browser-place-/);
    const publicUrl = new URL(page.url());
    expect(publicUrl.searchParams.get("published")).toBe("true");

    await page.context().clearCookies();
    await page.goto(publicUrl.pathname);
    await expect(
      page.getByRole("heading", { name: `Browser Place ${taxonomySuffix}` }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "A place submitted through the complete browser workflow.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Browser Travel Journal")).toHaveCount(0);
    await expect(
      page.getByText(
        "Private provenance for the submitter and administrators.",
      ),
    ).toHaveCount(0);
  });

  test("lets the submitter and an administrator edit how a place was found after approval", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    await signIn(page, user.email);
    await page.goto(`/my/submissions/${browserSubmissionId}`);
    await expect(
      page.getByRole("link", { name: "Edit submission" }),
    ).toHaveCount(0);
    await page.getByRole("link", { name: "Edit how you found it" }).click();
    await expect(page.getByLabel("Place name")).toHaveCount(0);
    await page.getByLabel("Source", { exact: true }).fill("Browser Walk-by");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\?updated=source$/);
    await expect(page.getByText("Browser Walk-by")).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, admin.email);
    await page.goto(`/admin/places/${browserSubmissionId}`);
    const section = page.getByRole("region", { name: "How you found it" });
    await expect(section.getByLabel("Source", { exact: true })).toHaveValue(
      "Browser Walk-by",
    );
    await section
      .getByLabel("Source", { exact: true })
      .fill("Browser Drive-by");
    await section.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\?source=updated$/);
    await expect(section.getByLabel("Source", { exact: true })).toHaveValue(
      "Browser Drive-by",
    );
  });

  test("keeps a user's visit ratings and notes private", async ({ page }) => {
    expect(browserSubmissionId).toBeTruthy();
    await signIn(page, user.email);
    await page.goto(
      `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}/visits`,
    );
    await page.getByLabel("Visit date").fill("2026-11-01");
    await page.getByLabel("Overall rating").selectOption("4");
    await page.getByLabel("Atmosphere rating (optional)").selectOption("5");
    await page
      .getByLabel("Private notes (optional)")
      .fill("A private browser visit snapshot.");
    // A photo suggested for the public gallery, pending an admin's review.
    await page.getByLabel("Photos (optional)").setInputFiles({
      buffer: await sharp({
        create: {
          background: { alpha: 1, b: 120, g: 160, r: 90 },
          channels: 4,
          height: 300,
          width: 400,
        },
      })
        .png()
        .toBuffer(),
      mimeType: "image/png",
      name: "browser-visit-photo.png",
    });
    await page.getByLabel("Suggest for the public gallery").check();
    await page.getByRole("button", { name: "Record visit" }).click();
    await expect(page).toHaveURL(/\/visits\?created=true$/);
    await expect(page.getByRole("status")).toContainText("Visit recorded");
    const visitPhotos = page.getByRole("region", {
      name: "Photos from 2026-11-01",
    });
    await expect(visitPhotos.getByRole("img")).toHaveCount(1);
    await expect(visitPhotos).toContainText("Pending review");

    await expect(
      page
        .getByRole("paragraph")
        .filter({ hasText: /^A private browser visit snapshot\.$/ }),
    ).toBeVisible();

    // On the place page the photo joins the gallery, marked as private.
    await page.goto(
      `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`,
    );
    await expect(page.getByText("Only you", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("img", {
        name: "Your photo from your visit on 2026-11-01",
      }),
    ).toBeVisible();

    // The details list the viewer's own visits, each linking to its record.
    const visitLink = page.getByRole("link", { name: "2026-11-01" });
    await expect(visitLink).toHaveAttribute(
      "href",
      /\/visits#visit-[0-9a-f-]+$/,
    );
    await visitLink.click();
    await expect(page).toHaveURL(/\/visits#visit-/);

    await page.goto("/my/visits");
    await expect(
      page.getByRole("cell", { name: `Browser Place ${taxonomySuffix}` }),
    ).toBeVisible();

    // The overview counts the visit and lists it among the recent ones.
    await page.goto("/my");
    const summary = page.getByRole("region", { name: "Activity summary" });
    await expect(
      summary.getByRole("link", { name: /Visits recorded/ }),
    ).not.toContainText("—");
    await expect(
      page.getByRole("table", { name: "Your most recent visits" }),
    ).toContainText(`Browser Place ${taxonomySuffix}`);
    await expect(page.getByText("No activity yet")).toHaveCount(0);

    await page.context().clearCookies();
    await page.goto(
      `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`,
    );
    await expect(
      page.getByText("A private browser visit snapshot."),
    ).toHaveCount(0);
    await expect(page.getByText("Only you", { exact: true })).toHaveCount(0);

    // An admin reviews the suggestion; rejecting keeps it private.
    await signIn(page, admin.email);
    await page.goto("/admin/photos");
    const suggestion = page
      .getByRole("article")
      .filter({ hasText: `Browser Place ${taxonomySuffix}` });
    await expect(suggestion.getByRole("img")).toBeVisible();
    await suggestion.getByRole("button", { name: "Reject" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Reject suggestion" })
      .click();
    await expect(page).toHaveURL(/decision=rejected$/);
    await expect(
      page.getByRole("article").filter({
        hasText: `Browser Place ${taxonomySuffix}`,
      }),
    ).toHaveCount(0);
  });

  test("keeps business cards private to the person who saved them", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const placePath = `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`;
    const placeName = `Browser Place ${taxonomySuffix}`;
    const cardImage = async (width: number, height: number, name: string) => ({
      buffer: await sharp({
        create: {
          background: { alpha: 1, b: 230, g: 220, r: 200 },
          channels: 4,
          height,
          width,
        },
      })
        .png()
        .toBuffer(),
      mimeType: "image/png",
      name,
    });

    await signIn(page, user.email);
    await page.goto(placePath);
    const section = page.getByRole("region", { name: "Your business cards" });
    await section.getByRole("link", { name: "Add a business card" }).click();
    await expect(page).toHaveURL(`${placePath}/business-cards`);
    await page
      .getByLabel("Card images")
      .setInputFiles([
        await cardImage(700, 400, "card-front.png"),
        await cardImage(400, 700, "card-back.png"),
      ]);
    await page.getByRole("button", { name: "Save cards" }).click();
    await expect(page).toHaveURL(/\/business-cards\?added=true$/);
    await expect(page.getByRole("status")).toContainText("Business card saved");
    await expect(
      page.getByRole("img", { name: /^Business card \d from / }),
    ).toHaveCount(2);

    // Reordering swaps the front and back.
    const firstBefore = await page
      .getByRole("img", { name: /^Business card 1 from / })
      .getAttribute("src");
    await page.getByRole("button", { name: "Move card 2 earlier" }).click();
    await expect(page).toHaveURL(/moved=true$/);
    await expect(
      page.getByRole("img", { name: /^Business card 2 from / }),
    ).toHaveAttribute("src", firstBefore!);

    // The place page shows the cards to their owner.
    await page.goto(placePath);
    await expect(
      section.getByRole("img", { name: /^Your business card \d from / }),
    ).toHaveCount(2);
    await expect(
      section.getByRole("link", { name: "Manage cards" }),
    ).toBeVisible();
    await page.goto("/my/business-cards");
    await expect(page.getByRole("link", { name: placeName })).toBeVisible();

    // Nobody else can load a card, not even an admin.
    const cardUrl = firstBefore!;
    expect((await page.request.get(cardUrl)).status()).toBe(200);
    await page.context().clearCookies();
    expect((await page.request.get(cardUrl)).status()).toBe(404);
    await page.goto(placePath);
    await expect(
      page.getByRole("region", { name: "Your business cards" }),
    ).toHaveCount(0);
    await signIn(page, admin.email);
    expect((await page.request.get(cardUrl)).status()).toBe(404);
    await page.goto(placePath);
    await expect(
      section.getByRole("link", { name: "Add a business card" }),
    ).toBeVisible();

    // The owner removes a card.
    await page.context().clearCookies();
    await signIn(page, user.email);
    await page.goto(`${placePath}/business-cards`);
    await expect(
      page.getByRole("button", { name: "Move card 1 earlier" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "More actions for card 2" }).click();
    await page.getByRole("menuitem", { name: "Remove card" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Remove card" })
      .click();
    await expect(page).toHaveURL(/deleted=true$/);
    await expect(
      page.getByRole("img", { name: /^Business card \d from / }),
    ).toHaveCount(1);
  });

  test("publishes and moderates a public review without using visit ratings", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const placePath = `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`;
    await signIn(page, user.email);
    await page.goto(`${placePath}/review`);
    await page.getByLabel("Overall rating").selectOption("5");
    await page.getByLabel("Service rating (optional)").selectOption("4");
    const reviewText = `A public browser review ${taxonomySuffix}.`;
    await page.getByLabel("Review text (optional)").fill(reviewText);
    await page.getByRole("button", { name: "Publish review" }).click();
    await expect(page).toHaveURL(/\/review\?saved=true$/);

    await page.context().clearCookies();
    await page.goto(placePath);
    await expect(
      page.getByRole("heading", { name: "5 out of 5" }),
    ).toBeVisible();
    await expect(page.getByText(reviewText)).toBeVisible();
    await expect(
      page.getByText("A private browser visit snapshot."),
    ).toHaveCount(0);

    await signIn(page, admin.email);
    await page.goto("/admin/reviews");
    const reviewRow = page.getByRole("row").filter({ hasText: reviewText });
    await reviewRow.getByRole("button", { name: "Hide" }).click();
    await expect(reviewRow).toContainText("hidden");

    await page.context().clearCookies();
    await page.goto(placePath);
    await expect(
      page.getByRole("heading", { name: "Not yet rated" }),
    ).toBeVisible();
    await expect(page.getByText(reviewText)).toHaveCount(0);
  });

  test("allows an administrator to edit and safely unpublish a canonical place", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const publicPath = `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`;
    await signIn(page, admin.email);
    await page.goto(`/admin/places/${browserSubmissionId}`);
    // Save looks inactive until the form has changes.
    const detailsForm = page.locator("form.taxonomy-form").first();
    await expect(detailsForm).toHaveAttribute("data-dirty", "false");
    await page
      .getByLabel("Description", { exact: true })
      .fill("An administrator-updated public description.");
    await expect(detailsForm).toHaveAttribute("data-dirty", "true");
    await page.getByLabel("Phone").fill("+1 212 555 0100");
    await page.getByLabel("Address", { exact: true }).fill("1 Browser Lane");
    await page.getByLabel("Address city").fill("Browserville");
    await page.getByLabel("Official website").fill("example.com/browser-place");
    await page
      .getByLabel("Map listing")
      .fill("https://maps.example.com/browser-place");
    // A profile address on the wrong site is caught before saving.
    const yelpField = page.getByLabel("Yelp", { exact: true });
    await yelpField.fill("example.com/not-yelp");
    expect(
      await yelpField.evaluate(
        (input: HTMLInputElement) => input.validity.patternMismatch,
      ),
    ).toBe(true);
    await yelpField.fill("www.yelp.com/biz/browser-place");
    await page
      .getByLabel("Instagram", { exact: true })
      .fill("instagram.com/browserplace");
    await page
      .locator("form.taxonomy-form")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect(page).toHaveURL(/\?updated=true$/);
    const customLabel = `Label ${taxonomySuffix.slice(0, 8)}`;
    const linkRows = page.locator(".place-links__row");
    await page.getByRole("button", { name: "Add link" }).click();
    await linkRows.nth(0).getByLabel("Label").selectOption("Custom…");
    const labelDialog = page.getByRole("dialog");
    await expect(
      labelDialog.getByRole("heading", { name: "Add a label" }),
    ).toBeVisible();
    await labelDialog.getByLabel("Label").fill(customLabel);
    await labelDialog.getByRole("button", { name: "Add label" }).click();
    await expect(labelDialog).toBeHidden();
    await expect(linkRows.nth(0).getByLabel("Label")).toHaveValue(/^custom:/);
    await linkRows.nth(0).getByLabel("URL").fill("example.com/browser-article");
    await linkRows.nth(0).getByLabel("URL").blur();
    await expect(linkRows.nth(0).getByLabel("URL")).toHaveValue(
      "https://example.com/browser-article",
    );
    await page.getByRole("button", { name: "Add link" }).click();
    await linkRows.nth(1).getByLabel("Label").selectOption("Yelp");
    await linkRows
      .nth(1)
      .getByLabel("URL")
      .fill("https://www.yelp.com/biz/browser-place");
    await linkRows
      .nth(1)
      .getByLabel("Title (optional)")
      .fill("Browser Place on Yelp");
    await page.getByRole("button", { name: "Move link 2 up" }).click();
    await page
      .locator("form.place-links-form")
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect(page).toHaveURL(/\?links=updated$/);
    // Saving the links leaves the place details as they were.
    await expect(page.getByLabel("Address city")).toHaveValue("Browserville");
    // The custom label is now offered to future links.
    await expect(
      linkRows.nth(1).getByLabel("Label").locator("option", {
        hasText: customLabel,
      }),
    ).toHaveAttribute("value", /^id:/);
    await page.goto(publicPath);
    await expect(
      page.getByText("An administrator-updated public description."),
    ).toBeVisible();
    await expect(
      page.getByText(/1 Browser Lane, Browserville, New York, United States/),
    ).toBeVisible();
    await expect(page).toHaveTitle(
      new RegExp(`Browser Place ${taxonomySuffix}`),
    );
    await expect(
      page.getByRole("link", { name: "Visit official website" }),
    ).toHaveAttribute("href", "https://example.com/browser-place");
    // The address links to the map listing.
    await expect(
      page.getByRole("link", {
        name: /^1 Browser Lane, Browserville, New York, United States/,
      }),
    ).toHaveAttribute("href", "https://maps.example.com/browser-place");
    await expect(page.getByText("View on map")).toHaveCount(0);
    // The details show the type, labelled "Cuisine" only for restaurants.
    const details = page.locator(".public-place__body dl");
    await expect(details.locator("dt", { hasText: /^Category$/ })).toHaveCount(
      0,
    );
    await expect(
      details.locator("div", {
        has: page.locator("dt", { hasText: /^Type$/ }),
      }),
    ).toContainText("Browser-tested place");
    const profileLinks = page.locator(".place-profile-links a");
    await expect(profileLinks).toHaveText(["Yelp", "Instagram"]);
    await expect(profileLinks.first()).toHaveAttribute(
      "href",
      "https://www.yelp.com/biz/browser-place",
    );
    const publicLinks = page.locator(".place-link-list a");
    await expect(publicLinks).toHaveText([
      "Browser Place on Yelp",
      customLabel,
    ]);
    await expect(publicLinks.nth(1)).toHaveAttribute(
      "href",
      "https://example.com/browser-article",
    );
    // US numbers are saved as 123-456-7890 and dial with the +1 code.
    await expect(
      page.getByRole("link", { name: "212-555-0100" }),
    ).toHaveAttribute("href", "tel:+12125550100");

    await page.goto(`/admin/places/${browserSubmissionId}`);
    const unpublishTrigger = page.getByRole("button", { name: "Unpublish" });
    await unpublishTrigger.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", {
        name: `Unpublish Browser Place ${taxonomySuffix}?`,
      }),
    ).toBeVisible();
    const cancelUnpublish = page.getByRole("button", { name: "Cancel" });
    const confirmUnpublish = page.getByRole("button", {
      name: "Unpublish place",
    });
    await expect(cancelUnpublish).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(confirmUnpublish).toBeFocused();
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(() => {
        const activeElement = document.activeElement;
        const openDialog = document.querySelector("dialog[open]");
        return (
          activeElement === document.body ||
          (activeElement instanceof HTMLElement &&
            openDialog?.contains(activeElement))
        );
      }),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect(cancelUnpublish).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", {
        name: `Unpublish Browser Place ${taxonomySuffix}?`,
      }),
    ).not.toBeVisible();
    await expect(unpublishTrigger).toBeFocused();
    await page.getByRole("button", { name: "Unpublish" }).click();
    await page.getByRole("button", { name: "Unpublish place" }).click();
    await expect(page).toHaveURL(/publication=unpublished$/);
    await page.goto(publicPath);
    await expect(
      page.getByRole("heading", {
        name: "This place is not in the archive.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `Browser Place ${taxonomySuffix}` }),
    ).toHaveCount(0);

    await page.goto(`/admin/places/${browserSubmissionId}`);
    await page.getByRole("button", { name: "Republish" }).click();
    await expect(page).toHaveURL(/publication=published$/);
    await page.goto(publicPath);
    await expect(
      page.getByRole("heading", { name: `Browser Place ${taxonomySuffix}` }),
    ).toBeVisible();

    // A place with other people's history can't be deleted, only archived.
    const lifecycleMenu = page.getByRole("button", {
      name: `More actions for Browser Place ${taxonomySuffix}`,
    });
    await page.goto(`/admin/places/${browserSubmissionId}`);
    await lifecycleMenu.click();
    await page.getByRole("menuitem", { name: "Delete place" }).click();
    const blocked = page.getByRole("dialog", {
      name: "This place can't be deleted",
    });
    await expect(blocked).toContainText(
      "it is still published (unpublish it first)",
    );
    await expect(blocked).toContainText("another person submitted it");
    await page.keyboard.press("Escape");
    await lifecycleMenu.click();
    await page.getByRole("menuitem", { name: "Archive place" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Archive place" })
      .click();
    await expect(page).toHaveURL(/lifecycle=archived$/);
    await expect(page.getByRole("button", { name: "Unpublish" })).toHaveCount(
      0,
    );
    await page.goto(publicPath);
    await expect(
      page.getByRole("heading", {
        name: "This place is not in the archive.",
      }),
    ).toBeVisible();
    await page.goto(`/admin/places/${browserSubmissionId}`);
    await lifecycleMenu.click();
    await page.getByRole("menuitem", { name: "Restore place" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Restore place" })
      .click();
    await expect(page).toHaveURL(/lifecycle=restored$/);
    await page.getByRole("button", { name: "Republish" }).click();
    await expect(page).toHaveURL(/publication=published$/);

    await page.goto(
      `/admin/places?q=${encodeURIComponent(`Browser Place ${taxonomySuffix}`)}&status=published&sort=name`,
    );
    await expect(page.getByLabel("Search places")).toHaveValue(
      `Browser Place ${taxonomySuffix}`,
    );
    await expect(page.getByLabel("Status")).toHaveValue("published");
    await expect(page.getByLabel("Sort")).toHaveValue("name");
    const repositoryRow = page
      .getByRole("row")
      .filter({ hasText: `Browser Place ${taxonomySuffix}` });
    await expect(repositoryRow).toContainText("published");
    await expect(page.getByText("Page 1 of 1 · 1 total")).toBeVisible();

    // Filters apply as they change; there is no Apply button.
    await expect(page.getByRole("button", { name: "Apply" })).toHaveCount(0);
    await page.getByLabel("Status").selectOption("pending_review");
    await expect(page).toHaveURL(/status=pending_review/);
    await expect(repositoryRow).toHaveCount(0);
    await page.getByLabel("Status").selectOption("all");
    await expect(page).toHaveURL(/status=all/);
    await page.getByLabel("Search places").fill("no place has this name");
    await expect(page).toHaveURL(/q=no\+place\+has\+this\+name/);
    await expect(repositoryRow).toHaveCount(0);
    await expect(page.getByLabel("Search places")).toBeFocused();
  });

  test("uploads, publishes, and removes optimized place media", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const publicPath = `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`;
    const source = await sharp({
      create: {
        background: { b: 80, g: 120, r: 180 },
        channels: 3,
        height: 600,
        width: 900,
      },
    })
      .png()
      .toBuffer();

    await signIn(page, admin.email);
    await page.goto(`/admin/places/${browserSubmissionId}`);
    const uploadForm = page.getByRole("form", { name: "Upload an image" });
    await uploadForm.getByLabel("Image", { exact: true }).setInputFiles({
      buffer: source,
      mimeType: "image/png",
      name: "browser-place.png",
    });
    await uploadForm
      .getByLabel("Alternative text")
      .fill("A warm abstract travel scene");
    await expect(
      uploadForm.getByLabel("This image is decorative"),
    ).toBeDisabled();
    await uploadForm
      .getByLabel("Caption (optional)")
      .fill("Browser media caption");
    await uploadForm
      .getByRole("button", { name: "Upload", exact: true })
      .click();
    await expect(page).toHaveURL(/media=uploaded$/);
    await expect(
      page.getByRole("img", { name: "A warm abstract travel scene" }),
    ).toBeVisible();

    // A second image brings up the reorder buttons; the cover moves right.
    await uploadForm.getByLabel("Image", { exact: true }).setInputFiles({
      buffer: source,
      mimeType: "image/png",
      name: "browser-place-decorative.png",
    });
    await uploadForm.getByLabel("This image is decorative").check();
    await expect(uploadForm.getByLabel("Alternative text")).toBeDisabled();
    await uploadForm
      .getByRole("button", { name: "Upload", exact: true })
      .click();
    await expect(page).toHaveURL(/media=uploaded$/);
    await expect(
      page.getByRole("heading", { name: "Place Images 2/12" }),
    ).toBeVisible();
    const captionedCard = page
      .getByRole("article")
      .filter({ hasText: "Browser media caption" });
    await expect(
      captionedCard.getByRole("button", { name: "Move left" }),
    ).toBeDisabled();
    await captionedCard.getByRole("button", { name: "Move right" }).click();
    await expect(page).toHaveURL(/media=reordered$/);
    // Only the first image is labelled; the moved image is now second.
    await expect(page.getByText("Cover image", { exact: true })).toHaveCount(1);
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: "Browser media caption" })
        .getByText("Cover image", { exact: true }),
    ).toHaveCount(0);

    // Editing details keeps the file; decorative and alt text still exclude
    // each other.
    await page
      .getByRole("article")
      .filter({ hasText: "Browser media caption" })
      .getByRole("button", { name: "More actions for image 2" })
      .click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    const editDialog = page.getByRole("dialog");
    await expect(
      editDialog.getByLabel("This image is decorative"),
    ).toBeDisabled();
    await editDialog
      .getByLabel("Caption (optional)")
      .fill("Edited browser media caption");
    await editDialog.getByRole("button", { name: "Save details" }).click();
    await expect(page).toHaveURL(/media=updated$/);
    await expect(
      page.getByText("Edited browser media caption", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("article")
      .filter({ hasText: "Edited browser media caption" })
      .getByRole("button", { name: "More actions for image 2" })
      .click();
    await page.getByRole("menuitem", { name: "Edit details" }).click();
    await editDialog
      .getByLabel("Caption (optional)")
      .fill("Browser media caption");
    await editDialog.getByRole("button", { name: "Save details" }).click();
    await expect(page).toHaveURL(/media=updated$/);

    // Replacing keeps the caption and alternative text.
    await page
      .getByRole("article")
      .filter({ hasText: "Browser media caption" })
      .getByRole("button", { name: "More actions for image 2" })
      .click();
    await page.getByRole("menuitem", { name: "Replace image" }).click();
    const replaceDialog = page.getByRole("dialog");
    await replaceDialog.getByLabel("New image").setInputFiles({
      buffer: source,
      mimeType: "image/png",
      name: "browser-place-replacement.png",
    });
    await replaceDialog.getByRole("button", { name: "Replace image" }).click();
    await expect(page).toHaveURL(/media=replaced$/);
    await expect(
      page.getByRole("img", { name: "A warm abstract travel scene" }),
    ).toBeVisible();

    await page.context().clearCookies();
    await page.goto(publicPath);
    await expect(
      page.getByRole("img", { name: "A warm abstract travel scene" }),
    ).toBeVisible();
    await expect(page.getByText("Browser media caption")).toBeVisible();

    // Clicking an image opens the viewer, which steps between images.
    await page
      .getByRole("button", { name: "View image 2 of 2 larger" })
      .click();
    const viewer = page.getByRole("dialog", { name: "Image viewer" });
    await expect(
      viewer.getByRole("img", { name: "A warm abstract travel scene" }),
    ).toBeVisible();
    await expect(viewer.getByText("2 / 2")).toBeVisible();
    await viewer.getByRole("button", { name: "Next image" }).click();
    await expect(viewer.getByText("1 / 2")).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(viewer.getByText("2 / 2")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    await signIn(page, admin.email);
    await page.goto(`/admin/places/${browserSubmissionId}`);
    const mediaCard = page
      .getByRole("article")
      .filter({ hasText: "Browser media caption" });
    await mediaCard.getByRole("button", { name: /^More actions for/ }).click();
    await page.getByRole("menuitem", { name: "Remove image" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Remove image" })
      .click();
    await expect(page).toHaveURL(/media=deleted$/);

    await page.context().clearCookies();
    await page.goto(publicPath);
    await expect(
      page.getByRole("img", { name: "A warm abstract travel scene" }),
    ).toHaveCount(0);
  });

  test("discovers published places without exposing private activity", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const placeName = `Browser Place ${taxonomySuffix}`;

    await page.goto("/places");
    await page.getByLabel("Search public places").fill(placeName);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/\/places\?q=Browser\+Place/);
    const guestCard = page.getByRole("article").filter({ hasText: placeName });
    await expect(
      guestCard.getByRole("heading", { name: placeName }),
    ).toBeVisible();
    await expect(guestCard).toContainText("Not yet rated");
    await expect(guestCard).not.toContainText("Your visits");

    await page.goto("/cities");
    await page
      .getByRole("link", { name: new RegExp(taxonomyCityName) })
      .click();
    await expect(
      page.getByRole("heading", { name: taxonomyCityName }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: placeName })).toBeVisible();

    await page.goto("/categories");
    await page
      .getByRole("link", { name: new RegExp(taxonomyCategoryName) })
      .click();
    await expect(
      page.getByRole("heading", { name: taxonomyCategoryName }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: placeName })).toBeVisible();

    await signIn(page, user.email);
    await page.goto(`/places?q=${encodeURIComponent(placeName)}`);
    const ownerCard = page.getByRole("article").filter({ hasText: placeName });
    await expect(ownerCard).toContainText("Your visits · 1");
    await expect(ownerCard).not.toContainText("private browser visit snapshot");

    // The card's menu offers a suggested edit to users and an edit to admins.
    const cardMenu = `More actions for ${placeName}`;
    await ownerCard.getByRole("button", { name: cardMenu }).click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Suggest an edit",
      "Record a visit",
      "Write a review",
      "Business cards",
    ]);
    await page.getByRole("menuitem", { name: "Record a visit" }).click();
    await expect(page).toHaveURL(
      `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}/visits`,
    );

    await page.context().clearCookies();
    await signIn(page, admin.email);
    await page.goto(`/places?q=${encodeURIComponent(placeName)}`);
    await page
      .getByRole("article")
      .filter({ hasText: placeName })
      .getByRole("button", { name: cardMenu })
      .click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Edit",
      "Record a visit",
      "Write a review",
      "Business cards",
    ]);
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await expect(page).toHaveURL(`/admin/places/${browserSubmissionId}`);

    // The place page also offers admins Edit instead of Suggest an edit.
    await page.goto(
      `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`,
    );
    await expect(
      page.getByRole("link", { name: "Suggest an edit" }),
    ).toHaveCount(0);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(`/admin/places/${browserSubmissionId}`);
  });

  test("submits and approves a published-place change proposal", async ({
    page,
  }) => {
    expect(browserSubmissionId).toBeTruthy();
    const placeName = `Browser Place ${taxonomySuffix}`;
    const placePath = `/places/${browserSubmissionId}/browser-place-${taxonomySuffix}`;
    const proposedDescription = `A browser-approved proposed description ${taxonomySuffix}.`;

    await signIn(page, user.email);
    await page.goto(placePath);
    await page.getByRole("link", { name: "Suggest an edit" }).click();
    await expect(
      page.getByRole("heading", { name: `Suggest an edit to ${placeName}` }),
    ).toBeVisible();
    await page
      .getByLabel("Description", { exact: true })
      .fill(proposedDescription);
    await page
      .getByLabel("Notes for the administrator")
      .fill("Private evidence for the proposal reviewer.");
    await page.getByRole("button", { name: "Submit proposed edit" }).click();
    await expect(page).toHaveURL(/\/my\/proposals\/[0-9a-f-]+\?created=true$/);
    await expect(page.getByRole("status")).toContainText(
      "submitted for administrative review",
    );
    await expect(page.getByText(proposedDescription)).toBeVisible();

    await page.context().clearCookies();
    await signIn(page, admin.email);
    await page.goto("/admin/proposals");
    const proposalRow = page.getByRole("row").filter({ hasText: placeName });
    await proposalRow.getByRole("link", { name: "Compare" }).click();
    await expect(
      page.getByRole("heading", { name: `Edit to ${placeName}` }),
    ).toBeVisible();
    await expect(
      page.getByText("Private evidence for the proposal reviewer."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Approve changes" }).click();
    await expect(page).toHaveURL(/proposal=approved$/);
    await expect(page.getByText(proposedDescription)).toBeVisible();
  });

  test("provisions and manages an account without exposing private activity", async ({
    page,
  }) => {
    const managedEmail = `managed-${taxonomySuffix}@example.test`;
    await page.context().clearCookies();
    await signIn(page, admin.email);
    await sql`
      update session
         set created_at = now() - interval '20 minutes'
       where user_id = ${admin.id}
    `;
    await page.goto("/admin/users/new");
    await expect(page).toHaveURL(
      /\/sign-in\?returnTo=%2Fadmin%2Fusers%2Fnew&fresh=required$/,
    );
    await expect(page.getByRole("status")).toContainText(
      "Confirm your identity",
    );
    await expect(page.getByLabel("Email address")).toHaveValue(admin.email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/users\/new$/);
    await page.getByLabel("Name").fill("Managed Browser User");
    await page.getByLabel("Email address").fill(managedEmail);
    await page.getByRole("button", { name: "Provision user" }).click();
    await expect(page.getByRole("status")).toContainText(
      /single-use link ready/i,
    );
    const setupLink = page.getByLabel("Setup link");
    await expect(setupLink).toHaveValue(/\/account\/setup#token=/);
    const manageLink = page.getByRole("link", { name: "Manage account" });
    administratedUserId = (await manageLink.getAttribute("href"))
      ?.split("/")
      .at(-1);
    expect(administratedUserId).toBeTruthy();
    await manageLink.click();
    await expect(
      page.getByRole("heading", { name: "Managed Browser User" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Generate replacement link" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "new recovery link was generated",
    );

    await page.getByRole("button", { name: "Suspend account" }).click();
    await page.getByLabel("Reason").fill("Browser lifecycle verification");
    await page.getByRole("button", { name: "Suspend account" }).last().click();
    await expect(page).toHaveURL(/updated=suspended$/);
    await page.getByRole("button", { name: "Restore account" }).click();
    await expect(page).toHaveURL(/updated=restored$/);

    await page.getByRole("button", { name: "Delete account" }).click();
    await page.getByLabel(`Type ${managedEmail} to confirm`).fill(managedEmail);
    await page.getByRole("button", { name: "Permanently delete" }).click();
    await expect(page).toHaveURL(/\/admin\/users\?deleted=true$/);
    await expect(page.getByRole("status")).toContainText(
      "private activity were deleted",
    );

    await page.goto(
      `/admin/audit?q=${encodeURIComponent(administratedUserId ?? "")}`,
    );
    const deletionEvent = page
      .getByRole("row")
      .filter({ hasText: "user · deleted" })
      .filter({ hasText: administratedUserId ?? "missing-managed-user-id" });
    await expect(deletionEvent).toBeVisible();
  });

  test("updates the signed-in profile, password, and owned sessions", async ({
    page,
  }) => {
    const updatedPassword = "Updated-browser-password-456!";
    await page.context().clearCookies();
    await signIn(page, user.email);
    await page.goto("/account");
    await page.getByLabel("Name", { exact: true }).fill("Updated Browser User");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page).toHaveURL(/\/account\?updated=true$/);
    await expect(page.getByRole("status")).toContainText("profile was updated");

    const secondarySessionId = randomUUID();
    await sql`
      insert into session (id, token, user_id, expires_at, user_agent)
      values (
        ${secondarySessionId},
        ${randomUUID()},
        ${user.id},
        now() + interval '1 day',
        'Secondary browser test agent'
      )
    `;
    await page.goto("/account/security");
    await expect(page.getByText("Current browser")).toBeVisible();
    const secondarySession = page
      .getByRole("article")
      .filter({ hasText: "Secondary browser test agent" });
    await secondarySession.getByRole("button", { name: "End session" }).click();
    await expect(page).toHaveURL(/updated=session$/);
    await expect(page.getByRole("status")).toContainText(
      "selected session was ended",
    );

    await page.getByLabel("Current password").fill(password);
    await page
      .getByLabel("New password", { exact: true })
      .fill(updatedPassword);
    await page.getByLabel("Confirm new password").fill(updatedPassword);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page).toHaveURL(/updated=password$/);
    await expect(page.getByRole("status")).toContainText(
      "password was changed",
    );
  });

  test("exchanges and consumes a one-time setup link", async ({ page }) => {
    const provisioned = await provisionUser(
      { id: admin.id, role: "admin" },
      {
        email: `setup-${randomUUID()}@example.test`,
        name: "Setup Browser User",
      },
    );
    setupUserId = provisioned.userId;
    const token = new URLSearchParams(
      new URL(provisioned.setupUrl).hash.slice(1),
    ).get("token");
    expect(token).toBeTruthy();
    await expect(isSetupTokenUsable(token ?? "")).resolves.toBe(true);

    const setupRequestPromise = page.waitForRequest(
      (request) => new URL(request.url()).pathname === "/account/setup",
    );
    await page.goto(provisioned.setupUrl);
    const setupRequest = await setupRequestPromise;
    expect(setupRequest.url()).not.toContain(token ?? "missing-token");
    await expect(page).toHaveURL(/\/account\/setup$/);
    const passwordInput = page.getByLabel("Password", { exact: true });
    await expect(passwordInput).toBeVisible();
    await passwordInput.fill(password);
    await page.getByLabel("Confirm password").fill(password);
    await page.getByRole("button", { name: "Complete account setup" }).click();
    await expect(page).toHaveURL(/\/sign-in\?setup=complete$/);

    await signIn(page, provisioned.email);
    await expect(
      page.getByRole("heading", { name: /welcome, setup browser user/i }),
    ).toBeVisible();
  });
});
