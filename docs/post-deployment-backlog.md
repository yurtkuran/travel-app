# Post-Deployment Backlog

> **Document status:** Living document
> **Started:** 2026-11-14
> **Applies after:** Initial TravelTrove production deployment

This document captures improvements to address after the initial deployment.
Items listed here are follow-up work rather than blockers for the Phase 9
deployment gate, except for [shakedown findings](#shakedown-findings) that are
explicitly classified as blocking the Phase 9A exit. Prioritization should be
informed by production use, impact, risk, and implementation dependencies.

## Administration taxonomy

| ID      | Item                                             | Status   |
| ------- | ------------------------------------------------ | -------- |
| TAX-001 | Add the ability to edit cities                   | Captured |
| TAX-002 | Add the ability to edit categories               | Captured |
| TAX-003 | Apply city and category sort changes immediately | Captured |

### TAX-001 — Edit cities

Allow an administrator to edit an existing city from the city-management
workflow.

Expected outcome:

- Administrators can open and update an existing city.
- Server-side validation continues to enforce the city, region, and country
  uniqueness rules.
- Existing place associations and history remain intact after an edit.
- Changes are recorded in the audit log without exposing private activity.
- The workflow provides accessible success and validation feedback.

Before implementation, define which city fields are editable and how a changed
city slug affects existing public URLs and bookmarks.

### TAX-002 — Edit categories

Allow an administrator to edit an existing category from the
category-management workflow.

Expected outcome:

- Administrators can open and update an existing category.
- Server-side validation continues to enforce category uniqueness and field
  constraints.
- Existing place associations, reviews, visits, and rating history remain
  intact after an edit.
- Changes are recorded in the audit log without exposing private activity.
- The workflow provides accessible success and validation feedback.

Before implementation, define the editable category fields, whether rating
capabilities are part of this workflow, and how a changed category slug affects
existing public URLs and bookmarks.

### TAX-003 — Apply sort changes immediately

On the city and category management lists, update the displayed order as soon
as the administrator changes the sort selection and remove the **Apply** button.

Expected outcome:

- Changing the sort selection immediately updates the URL state and result
  order.
- The current search value is preserved when the sort changes.
- Pagination returns to the first page when the new ordering is applied.
- Search remains operable with the keyboard after the **Apply** button is
  removed.
- Loading, focus, and screen-reader feedback remain clear during the update.

## User administration

| ID      | Item                                     | Status   |
| ------- | ---------------------------------------- | -------- |
| USR-001 | Add the ability to edit an existing user | Captured |

### USR-001 — Edit users

Allow an administrator to edit an existing user from the account-management
workflow.

Expected outcome:

- Administrators can open and update the permitted account fields.
- Server-side validation preserves unique email addresses and account
  integrity.
- Editing profile information does not expose or alter private user activity.
- Changes are recorded in the audit log.
- The workflow provides accessible success and validation feedback.

Before implementation, define which fields administrators may edit, whether an
email change requires reverification, and whether sensitive changes revoke
existing sessions.

## Shakedown findings

Findings observed during the Phase 9A local hosted-PostgreSQL shakedown. Items
classified as blocking must be resolved before the
[Phase 9A completion gate](implementation-plan.md#phase-9a-completion-gate)
is satisfied.

| ID      | Item                                                 | Status   |
| ------- | ---------------------------------------------------- | -------- |
| QA-001  | Restore passing CI on `master`                       | Done     |
| PLC-001 | Preserve the submitted recommendation date           | Done     |
| PLC-002 | Remove the short summary in favor of the description | Done     |
| PLC-003 | Geocode place addresses into map coordinates         | Captured |
| PLC-004 | Add an optional address city to places               | Done     |
| DEP-001 | Plan the Node.js 26 runtime upgrade                  | Captured |
| DEP-002 | Plan the postgres.js 4 driver upgrade                | Captured |
| DOC-001 | Align Phase 9 documentation with shakedown progress  | Captured |
| PLC-005 | Add a Yelp link field to the place forms             | Done     |

### QA-001 — Restore passing CI on `master`

**Classification:** Quality — blocks merging dependency and feature work.

**Resolution (2026-12-03):** The city form, a client component, built its
country names with `Intl.DisplayNames` on both the server and the browser. Node
and Chromium ship different ICU data (for example "Falkland Islands" vs
"Falkland Islands (Islas Malvinas)"), so every load of `/admin/cities` failed
hydration and React rebuilt the form, wiping any fields the test had already
filled. The server now computes the list once and passes it to the form, and
the test fails on any hydration error on that page instead of timing out.

**Original finding:** The browser test _allows an administrator to create city and category
taxonomy_ (`src/tests/e2e/authentication.spec.ts`) has failed on every `master`
push since `5a52f38`. The expected "was created" status message never appears,
and the server logs report React hydration mismatches. Because the failure is
intermittent, it also fails unrelated pull requests, including workflow-only
dependency updates.

Expected outcome:

- The hydration mismatch is identified and fixed at its source rather than
  suppressed.
- The taxonomy creation test passes consistently across all browser projects.
- `master` CI is green before further pull requests are merged.

### PLC-001 — Preserve the submitted recommendation date

**Classification:** Data integrity — blocks Phase 9A exit.

**Decision (2026-12-03):** The recommendation date stays part of private
provenance as an optional **Date recommended** field on the submission form.
A new submission pre-fills it with the submitter's local date (set in the
browser, so it does not depend on the server's UTC date). Saves store exactly
what the submitter entered, or nothing when cleared; the date is never derived.

**Original finding:** PR #10 removed the **Date recommended** field and now writes the place's
creation date into `recommended_on`. Draft updates overwrite the stored value
on every save, so a date entered before the change is lost when the draft is
next saved. The value is also derived from the database's UTC date, which can
differ from the submitter's local date.

Expected outcome:

- Existing `recommended_on` values are never overwritten by a derived date.
- The field either returns as optional user input or stops being written,
  consistent with the provenance contract in
  [place-model.md](product/place-model.md#recommendation-provenance).
- An integration test covers updating a draft that already has a
  recommendation date.

Before implementation, decide whether the recommendation date remains part of
private provenance.

### PLC-002 — Remove the short summary in favor of the description

**Decision (2026-12-03):** Places use a single description field. The short
summary is removed everywhere, and existing summaries are merged into the start
of the description by migration `0006_remove_place_short_summary`. The
description limit remains 5,000 characters; the migration fails rather than
truncating if a merged description would exceed it. Public cards show an excerpt
from the first paragraph of the description.

**Classification:** Product decision — data integrity if implemented as
currently drafted.

**Original finding:** uncommitted admin-form work removed the **Short summary**
field, merged any existing summary into the description, raised the description
limit to 5,502 characters, and cleared `short_summary` on every administrator
save. Public place cards displayed the short summary, and user submission and
proposal forms still treated the two fields separately with a 5,000-character
description limit.

Expected outcome:

- The place contract records one decision: separate fields or a single
  description.
- Administrator, submission, proposal, card, and search behavior follow the
  same rule and length limits.
- Existing summaries are migrated deliberately rather than altered as a side
  effect of saving.
- A suggested edit on any published place can be submitted without exceeding
  validation limits.

Before implementation, update the confirmed decision in
[place-model.md](product/place-model.md#confirmed-version-one-decisions).

### PLC-003 — Geocode place addresses into map coordinates

**Classification:** Enhancement — not committed scope; data integrity if
implemented as currently drafted.

**Decision (2026-12-03):** Coordinates come only from geocoding. The admin
place form no longer has latitude and longitude inputs, and saving a place
keeps any stored coordinates. Until geocoding ships, places without a map
listing show no map link.

Uncommitted work adds an optional Nominatim-compatible lookup that stores
coordinates after an administrator saves a place with a street address and no
coordinates. The same change removes the manual latitude and longitude fields
and clears stored coordinates whenever the address changes. With geocoding
disabled, which is the default, an address edit permanently removes coordinates
that can no longer be re-entered.

Expected outcome:

- Coordinates are never cleared unless a replacement source exists. Manual
  entry was removed by the decision above, so correcting a bad geocode needs
  its own path (for example re-geocoding, or using the map listing).
- Places published from submissions or changed through approved proposals are
  geocoded consistently, not only after an administrator save.
- Geocoded coordinates are attributable through `updated_by` or an audit event.
- Saving does not wait on the external lookup longer than an agreed budget.
- Provider choice, data-storage rights, attribution, and the privacy of sending
  place addresses to a third party are documented.

Before implementation, move this item into the implementation plan, because
version one defers map experiences beyond outbound map links.

### PLC-004 — Add an optional address city to places

**Decision (2026-12-03):** A place keeps one browse city (for example Napa) and
may record an optional **Address city** for its physical locality (for example
Yountville). Region and country always come from the city record; an address in
a different state than its browse city is accepted as a version-one limitation.
The address city appears in the public address, all three place forms, and the
submission and proposal review pages, and is included in public search. It is
not cleared automatically when the city changes; submitters and administrators
see and edit it alongside the city. Migration `0007_add_place_address_city`
adds the column.

**Classification:** Product decision.

**Original finding:** the geocoding work adds `address_city` and `address_region` so a place's
mailing locality can differ from its browse city. The place contract states that
city, region, and country come from the city record and are not duplicated on
the place. Approved proposals that change a place's city do not clear these
overrides, so a place can display a stale locality.

Expected outcome:

- The place contract states whether locality overrides are allowed.
- If retained, the overrides are editable through submissions and proposals,
  and are cleared or revalidated when the city changes.

### DEP-001 — Plan the Node.js 26 runtime upgrade

**Classification:** Maintenance — conflicts with a confirmed decision.

Dependabot PR #12 moves the container image to Node.js 26. The image build
fails because `corepack enable` is unavailable, and the dependency-boundary
test fails. The plan confirms Node.js 24 LTS, with pnpm pinned through Corepack.

Expected outcome:

- Close PR #12 and adopt a new major runtime only through a planned upgrade
  that updates `.nvmrc`, `.node-version`, CI, the Dockerfile, and the pnpm
  installation method together.
- Optionally configure Dependabot to ignore major Node.js image updates.

### DEP-002 — Plan the postgres.js 4 driver upgrade

**Classification:** Maintenance.

Dependabot PR #8 (postgres 3.4 to 4.1) has failed its quality job since
2026-11-16. A driver major version affects every database call, migration, and
backup verification path.

Expected outcome:

- Review the release notes for breaking changes and run the full integration,
  migration, and backup/restore suites before adopting the upgrade.
- Close the stale PR if the upgrade is postponed.

### DOC-001 — Align Phase 9 documentation with shakedown progress

**Classification:** Documentation.

`local-shakedown.md` states that implementation has not started, and the plan
lists Phase 9A as **Planned**. However, `quick-reference.md` describes an active
Supabase-backed shakedown. The phase-status table names Phase 9 "Deploy to
DigitalOcean" while its section is titled "Shakedown and deploy". Work since
2026-11-14 has no change-log entry.

Expected outcome:

- Phase 9A status, the runbook header, and the phase table reflect the actual
  state.
- The implementation-plan change log records work merged after 2026-11-14.
- Workflow documents (`AGENTS.md`) match the actual branch model; a `develop`
  branch does not currently exist.

### PLC-005 — Add a Yelp link field to the place forms

**Classification:** Enhancement — requested during the shakedown.

**Resolution (2026-12-04):** Generalized into labelled place links: any number
of links (up to 20) with a label chosen from a shared list that starts with
Yelp, plus custom labels. See
[Links](product/place-model.md#links) in the place model.

The place forms collected only an official website and a map listing. The admin
UI design shows a directory/Yelp link, and the schema already supports it
through the `directory_listing` place link type, so no migration is needed.

Expected outcome:

- The admin place form, user submission form, and suggest-an-edit form have an
  optional Yelp link field, validated like the other public HTTPS links.
- Submissions and approved proposals carry the link to the canonical place,
  and moderation review pages show it.
- The public place page shows the link alongside the official website and map
  link.
- The place model records whether the field accepts only Yelp URLs or any
  directory or review listing.

## Backlog governance

- Add newly observed items with a stable ID, concise outcome, and status.
- Record enough context to reproduce the issue or understand the requested
  improvement.
- Do not treat capture order as priority order.
- Move an item into the implementation plan when it becomes committed scope.
- Mark completed or declined items with the decision date and relevant release
  or rationale.
