"use client";

import { urlInputProps } from "@/features/places/url-input";
import { useActionState, useEffect, useRef } from "react";

import { useUnsavedChanges } from "@/components/forms/use-unsaved-changes";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import {
  type LinkLabelOption,
  placeProfileLinks,
  profileInputPattern,
} from "@/features/places/links";
import { PlaceLinksField } from "@/features/places/place-links-field";
import { initialSubmissionActionState } from "@/features/places/submission-action-state";
import type { OwnedSubmissionDetail } from "@/features/places/server/submissions";

import { createSubmissionAction, updateSubmissionAction } from "./actions";
import {
  type SubmissionImage,
  SubmissionImagePicker,
} from "./submission-image-picker";

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p className="field-error" id={id}>
      {message}
    </p>
  ) : null;
}

function describedBy(helpId: string, errorId: string, error?: string) {
  return `${helpId}${error ? ` ${errorId}` : ""}`;
}

// The website, map listing, and profile pages, each stored once per place.
const primaryLinkInputs = [
  {
    hint: "Enter a public web address",
    key: "officialWebsite",
    label: "Official website",
    pattern: undefined,
    placeholder: "www.example.com",
  },
  {
    hint: "Enter a public web address",
    key: "mapListing",
    label: "Map listing",
    pattern: undefined,
    placeholder: "maps.example.com/place",
  },
  ...placeProfileLinks.map(({ domain, key, label, placeholder }) => ({
    hint: `Enter a ${label} address, such as ${placeholder}`,
    key,
    label,
    pattern: profileInputPattern(domain),
    placeholder,
  })),
] as const;

export function SubmissionForm({
  categories,
  cities,
  images = [],
  labels,
  submission,
}: {
  categories: { id: string; label: string }[];
  cities: { id: string; label: string }[];
  /** The submission's saved images, when editing. */
  images?: SubmissionImage[];
  labels: LinkLabelOption[];
  submission?: OwnedSubmissionDetail;
}) {
  const [state, action, pending] = useActionState(
    submission ? updateSubmissionAction : createSubmissionAction,
    initialSubmissionActionState,
  );
  const { formProps, markDirty } = useUnsavedChanges();

  useEffect(() => {
    if (state.status === "error") markDirty();
  }, [markDirty, state.revision, state.status]);

  // Pre-fill a new submission with the submitter's local date. It is set after
  // hydration because the server's date (UTC) can differ from the browser's.
  const recommendedOnRef = useRef<HTMLInputElement>(null);
  const isNew = !submission;
  const awaitingReview = submission?.status === "pending_review";
  useEffect(() => {
    const input = recommendedOnRef.current;
    if (!isNew || !input || input.value) return;
    const today = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    const local = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    input.defaultValue = local;
    input.value = local;
  }, [isNew]);

  return (
    <form action={action} className="submission-form" {...formProps}>
      {submission ? (
        <input name="submissionId" type="hidden" value={submission.id} />
      ) : null}
      {state.message ? (
        <FeedbackBanner tone="error">{state.message}</FeedbackBanner>
      ) : null}

      <fieldset
        aria-labelledby="place-information-title"
        className="form-section"
      >
        <div className="form-section__heading">
          <h2 className="form-section__title" id="place-information-title">
            Place information
          </h2>
        </div>
        <div className="form-grid form-grid--two">
          <div className="form-field form-grid__wide">
            <label htmlFor="submission-name">Place name</label>
            <input
              aria-describedby={
                state.fieldErrors.name ? "submission-name-error" : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.name)}
              id="submission-name"
              maxLength={160}
              name="name"
              defaultValue={submission?.name ?? ""}
            />
            <FieldError
              id="submission-name-error"
              message={state.fieldErrors.name}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-city">City</label>
            <select
              aria-describedby={
                state.fieldErrors.cityId ? "submission-city-error" : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.cityId)}
              id="submission-city"
              name="cityId"
              defaultValue={submission?.cityId ?? ""}
            >
              <option value="">Select a city</option>
              {cities.map((city) => (
                <option key={city.id} value={city.id}>
                  {city.label}
                </option>
              ))}
            </select>
            <FieldError
              id="submission-city-error"
              message={state.fieldErrors.cityId}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-category">Category</label>
            <select
              aria-describedby={
                state.fieldErrors.categoryId
                  ? "submission-category-error"
                  : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.categoryId)}
              id="submission-category"
              name="categoryId"
              defaultValue={submission?.categoryId ?? ""}
            >
              <option value="">Select a category</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
            <FieldError
              id="submission-category-error"
              message={state.fieldErrors.categoryId}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-type">Type or cuisine</label>
            <input
              id="submission-type"
              maxLength={120}
              name="typeLabel"
              placeholder="Italian, cocktail bar, independent bookstore…"
              defaultValue={submission?.typeLabel ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-phone">Phone number</label>
            <input
              autoComplete="tel"
              id="submission-phone"
              maxLength={50}
              name="phone"
              type="tel"
              defaultValue={submission?.phone ?? ""}
            />
          </div>
          <div className="form-field form-grid__wide">
            <label htmlFor="submission-description">Description</label>
            <textarea
              id="submission-description"
              maxLength={5000}
              name="description"
              rows={4}
              defaultValue={submission?.description ?? ""}
            />
          </div>
        </div>
      </fieldset>

      <fieldset aria-labelledby="place-address-title" className="form-section">
        <div className="form-section__heading">
          <h2 className="form-section__title" id="place-address-title">
            Address
          </h2>
        </div>
        <div className="form-grid form-grid--two form-grid--address">
          <div className="form-field">
            <label htmlFor="submission-street">Address</label>
            <input
              autoComplete="street-address"
              id="submission-street"
              maxLength={200}
              name="streetAddress"
              defaultValue={submission?.streetAddress ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-address-two">Address Line 2</label>
            <input
              id="submission-address-two"
              maxLength={120}
              name="addressLine2"
              defaultValue={submission?.addressLine2 ?? ""}
            />
          </div>
          <div className="form-field">
            <div className="form-field__label-row">
              <label htmlFor="submission-address-city">Address city</label>
              <small id="submission-address-city-hint">
                Leave blank if the same as City.
              </small>
            </div>
            <input
              aria-describedby="submission-address-city-hint"
              autoComplete="address-level2"
              id="submission-address-city"
              maxLength={120}
              name="addressCity"
              defaultValue={submission?.addressCity ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-postal">Postal code</label>
            <input
              autoComplete="postal-code"
              id="submission-postal"
              maxLength={32}
              name="postalCode"
              defaultValue={submission?.postalCode ?? ""}
            />
          </div>
        </div>
      </fieldset>

      <fieldset aria-labelledby="place-links-title" className="form-section">
        <div className="form-section__heading">
          <h2 className="form-section__title" id="place-links-title">
            Links
          </h2>
          <p className="form-section__description">
            Share reviews, articles, or videos about the place. Links are
            published with the place after review.
          </p>
        </div>
        <div className="form-grid form-grid--two submission-form__profiles">
          {primaryLinkInputs.map(
            ({ hint, key, label, pattern, placeholder }) => (
              <div className="form-field" key={key}>
                <label htmlFor={`submission-${key}`}>{label}</label>
                <input
                  aria-describedby={
                    state.fieldErrors[key]
                      ? `submission-${key}-error`
                      : undefined
                  }
                  aria-invalid={Boolean(state.fieldErrors[key])}
                  defaultValue={submission?.[key] ?? ""}
                  id={`submission-${key}`}
                  maxLength={2048}
                  name={key}
                  pattern={pattern}
                  placeholder={placeholder}
                  title={hint}
                  {...urlInputProps}
                />
                <FieldError
                  id={`submission-${key}-error`}
                  message={state.fieldErrors[key]}
                />
              </div>
            ),
          )}
        </div>
        <PlaceLinksField
          customLabelNote="Your label is used for this link. An administrator reviews new labels before they are offered to everyone."
          error={state.fieldErrors.links}
          initialLinks={submission?.links}
          labels={labels}
          onChange={markDirty}
        />
      </fieldset>

      <fieldset aria-labelledby="place-images-title" className="form-section">
        <div className="form-section__heading">
          <h2 className="form-section__title" id="place-images-title">
            Images
          </h2>
          <p className="form-section__description">
            The first image becomes the cover. Images are published with the
            place after review.
          </p>
        </div>
        <SubmissionImagePicker
          error={state.fieldErrors.images}
          existing={images}
        />
      </fieldset>

      <fieldset
        aria-labelledby="place-provenance-title"
        className="form-section"
      >
        <div className="form-section__heading">
          <h2 className="form-section__title" id="place-provenance-title">
            How you found it
          </h2>
          <p className="form-section__description form-section__description--single-line">
            These details remain visible only to you and administrators. They
            are never published as place information.
          </p>
        </div>
        <div className="form-grid form-grid--two">
          <div className="form-field">
            <label htmlFor="submission-source-name">Source</label>
            <input
              id="submission-source-name"
              maxLength={160}
              name="sourceName"
              placeholder="A friend, Food & Wine, walked by…"
              defaultValue={submission?.sourceName ?? ""}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-source-url">Source URL</label>
            <input
              aria-describedby={describedBy(
                "submission-source-url-help",
                "submission-source-url-error",
                state.fieldErrors.sourceUrl,
              )}
              aria-invalid={Boolean(state.fieldErrors.sourceUrl)}
              id="submission-source-url"
              maxLength={2048}
              name="sourceUrl"
              placeholder="www.example.com"
              {...urlInputProps}
              defaultValue={submission?.sourceUrl ?? ""}
            />
            <p className="field-help" id="submission-source-url-help">
              Public HTTPS links only.
            </p>
            <FieldError
              id="submission-source-url-error"
              message={state.fieldErrors.sourceUrl}
            />
          </div>
          <div className="form-field">
            <label htmlFor="submission-recommended-on">Date recommended</label>
            <input
              aria-describedby={
                state.fieldErrors.recommendedOn
                  ? "submission-recommended-on-error"
                  : undefined
              }
              aria-invalid={Boolean(state.fieldErrors.recommendedOn)}
              id="submission-recommended-on"
              name="recommendedOn"
              ref={recommendedOnRef}
              type="date"
              defaultValue={submission?.recommendedOn ?? ""}
            />
            <FieldError
              id="submission-recommended-on-error"
              message={state.fieldErrors.recommendedOn}
            />
          </div>
          <div className="form-field form-grid__wide">
            <label htmlFor="submission-notes">Submission notes</label>
            <textarea
              id="submission-notes"
              maxLength={5000}
              name="submissionNotes"
              rows={3}
              defaultValue={submission?.submissionNotes ?? ""}
            />
          </div>
        </div>
      </fieldset>

      <div className="submission-form__actions">
        {awaitingReview ? (
          <p>
            Saving keeps your place in the review queue. Moving it back to
            drafts takes it out of the queue until you submit it again.
          </p>
        ) : (
          <p>
            Saving keeps the draft private. Submitting sends it to the
            administration review queue.
          </p>
        )}
        <div>
          <button
            className="button-secondary"
            disabled={pending}
            name="intent"
            type="submit"
            value="draft"
          >
            {awaitingReview
              ? "Move back to drafts"
              : submission
                ? "Save changes"
                : "Save draft"}
          </button>
          <button
            className="button-primary"
            disabled={pending}
            name="intent"
            type="submit"
            value="submit"
          >
            {pending
              ? "Saving…"
              : awaitingReview
                ? "Save changes"
                : "Submit for review"}
          </button>
        </div>
      </div>
    </form>
  );
}
