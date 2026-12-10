"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";

import { useUnsavedChanges } from "@/components/forms/use-unsaved-changes";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import type { PlaceProvenance } from "@/features/places/server/submissions";
import {
  initialSubmissionActionState,
  type SubmissionActionState,
} from "@/features/places/submission-action-state";
import { urlInputProps } from "@/features/places/url-input";

const heading = "How you found it";
const note =
  "Visible only to the submitter and administrators. Never published as place information.";

/**
 * Edits a place's private "How you found it" details on their own, such as
 * after the place has been approved.
 */
export function ProvenanceForm({
  action,
  cancelHref,
  placeId,
  provenance,
  variant,
}: {
  action: (
    previous: SubmissionActionState,
    formData: FormData,
  ) => Promise<SubmissionActionState>;
  /** Shown as a Cancel link beside Save, when given. */
  cancelHref?: string;
  placeId: string;
  provenance: PlaceProvenance | null;
  /** "card" matches the admin place page; "section" the submission pages. */
  variant: "card" | "section";
}) {
  const [state, formAction, pending] = useActionState(
    action,
    initialSubmissionActionState,
  );
  const { formProps, markDirty } = useUnsavedChanges();
  useEffect(() => {
    if (state.status === "error") markDirty();
  }, [markDirty, state.revision, state.status]);
  const errors = state.fieldErrors;

  const fields = (
    <div className="form-grid form-grid--two">
      <div className="form-field">
        <label htmlFor="provenance-source">Source</label>
        <input
          defaultValue={provenance?.sourceName ?? ""}
          id="provenance-source"
          maxLength={160}
          name="sourceName"
          placeholder="A friend, Food & Wine, walked by…"
        />
      </div>
      <div className="form-field">
        <label htmlFor="provenance-url">Source URL</label>
        <input
          aria-describedby={`provenance-url-help${errors.sourceUrl ? " provenance-url-error" : ""}`}
          aria-invalid={Boolean(errors.sourceUrl)}
          defaultValue={provenance?.sourceUrl ?? ""}
          id="provenance-url"
          maxLength={2048}
          name="sourceUrl"
          placeholder="www.example.com"
          {...urlInputProps}
        />
        <p className="field-help" id="provenance-url-help">
          Public HTTPS links only.
        </p>
        {errors.sourceUrl ? (
          <p className="field-error" id="provenance-url-error">
            {errors.sourceUrl}
          </p>
        ) : null}
      </div>
      <div className="form-field">
        <label htmlFor="provenance-recommended-on">Date recommended</label>
        <input
          aria-describedby={
            errors.recommendedOn ? "provenance-recommended-on-error" : undefined
          }
          aria-invalid={Boolean(errors.recommendedOn)}
          defaultValue={provenance?.recommendedOn ?? ""}
          id="provenance-recommended-on"
          name="recommendedOn"
          type="date"
        />
        {errors.recommendedOn ? (
          <p className="field-error" id="provenance-recommended-on-error">
            {errors.recommendedOn}
          </p>
        ) : null}
      </div>
      <div className="form-field form-grid__wide">
        <label htmlFor="provenance-notes">Submission notes</label>
        <textarea
          defaultValue={provenance?.submissionNotes ?? ""}
          id="provenance-notes"
          maxLength={5000}
          name="submissionNotes"
          rows={3}
        />
      </div>
    </div>
  );
  const actions = (
    <div className="taxonomy-form__actions provenance-form__actions">
      {cancelHref ? (
        <Link className="button-secondary" href={cancelHref}>
          Cancel
        </Link>
      ) : null}
      <button
        className="button-primary button-save"
        disabled={pending}
        type="submit"
      >
        {pending ? "Saving…" : "Save"}
      </button>
    </div>
  );
  const message = state.message ? (
    <FeedbackBanner tone="error">{state.message}</FeedbackBanner>
  ) : null;

  return (
    <form action={formAction} {...formProps}>
      <input name="placeId" type="hidden" value={placeId} />
      {variant === "card" ? (
        <section aria-labelledby="provenance-heading" className="media-manager">
          <div className="management-list__heading">
            <h2 id="provenance-heading">{heading}</h2>
            <p className="media-manager__note">{note}</p>
          </div>
          <div className="taxonomy-form">
            {message}
            {fields}
            {actions}
          </div>
        </section>
      ) : (
        <div className="submission-form">
          {message}
          <fieldset
            aria-labelledby="provenance-heading"
            className="form-section"
          >
            <div className="form-section__heading">
              <h2 className="form-section__title" id="provenance-heading">
                {heading}
              </h2>
              <p className="form-section__description">{note}</p>
            </div>
            {fields}
          </fieldset>
          {actions}
        </div>
      )}
    </form>
  );
}
