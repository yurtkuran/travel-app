import Link from "next/link";
import { notFound } from "next/navigation";

import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { PageHeading } from "@/components/ui/page-heading";
import { requireCurrentSession } from "@/features/auth/server/session";
import { listActiveLinkLabels } from "@/features/places/server/links";
import {
  getOwnSubmission,
  listSubmissionTaxonomy,
} from "@/features/places/server/submissions";
import { listPlaceMedia, thumbnailUrl } from "@/features/media/server/media";
import { PlaceLinkList } from "@/features/places/place-link-list";
import {
  primaryLinkEntries,
  PrimaryLinkList,
} from "@/features/places/primary-link-list";
import { SubmissionImageGrid } from "@/features/places/submission-image-grid";
import { ProvenanceForm } from "@/features/places/provenance-form";
import { SubmissionStatus } from "@/features/places/submission-status";

import { SubmissionForm } from "../new/submission-form";
import { updateOwnProvenanceAction } from "./actions";

function Detail({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="detail-item">
      <dt>{label}</dt>
      <dd>{value || "Not provided"}</dd>
    </div>
  );
}

export default async function SubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ submissionId: string }>;
  searchParams: Promise<{
    created?: string | string[];
    edit?: string | string[];
    images?: string | string[];
    updated?: string | string[];
  }>;
}) {
  const { submissionId } = await params;
  const query = await searchParams;
  const session = await requireCurrentSession(
    `/my/submissions/${submissionId}`,
  );
  const submission = await getOwnSubmission(session.actor, submissionId);
  if (!submission) notFound();
  const created = typeof query.created === "string" ? query.created : undefined;
  const updated = typeof query.updated === "string" ? query.updated : undefined;
  // Until an administrator decides, the whole submission can be edited;
  // afterwards only the private "How you found it" details can.
  const editable =
    submission.status === "draft" || submission.status === "pending_review";
  const editing = query.edit === "true" && editable;
  const editingSource = query.edit === "source" && !editable;
  const editHref = `/my/submissions/${submission.id}?edit=${editable ? "true" : "source"}`;
  const editLabel =
    submission.status === "draft"
      ? "Edit draft"
      : editable
        ? "Edit submission"
        : "Edit how you found it";
  const images = await listPlaceMedia(submission.id, "all");
  const failedImages = typeof query.images === "string" ? query.images : null;
  const [taxonomy, labels] = editing
    ? await Promise.all([
        listSubmissionTaxonomy(session.actor),
        listActiveLinkLabels(),
      ])
    : [null, []];

  return (
    <>
      <PageHeading
        action={
          <div className="moderation-actions">
            <SubmissionStatus status={submission.status} />
            <Link
              className="button-secondary"
              href={
                editing || editingSource
                  ? `/my/submissions/${submission.id}`
                  : editHref
              }
            >
              {editing || editingSource ? "Cancel editing" : editLabel}
            </Link>
          </div>
        }
        description="Review the public place information and the private recommendation provenance attached to this contribution."
        eyebrow="Contribution workspace"
        title={submission.name ?? "Untitled draft"}
      />
      {created || updated ? (
        <div className="content-feedback">
          <FeedbackBanner tone="success">
            {created === "submitted" || updated === "submitted"
              ? "Your place was submitted for administrative review."
              : updated === "pending"
                ? "Your changes were saved. The place is still waiting for review."
                : updated === "source"
                  ? "Your “How you found it” details were saved."
                  : updated === "draft"
                    ? "Your private draft changes were saved."
                    : "Your private draft was saved."}
          </FeedbackBanner>
        </div>
      ) : null}
      {failedImages ? (
        <div className="content-feedback">
          <FeedbackBanner tone="error">
            {failedImages === "1"
              ? "One image change could not be saved."
              : `${failedImages} image changes could not be saved.`}{" "}
            Check that each image is a readable JPEG, PNG, or WebP file and try
            again.
          </FeedbackBanner>
        </div>
      ) : null}
      {submission.moderationReason ? (
        <div className="content-feedback">
          <FeedbackBanner title="Administrator decision" tone="error">
            {submission.moderationReason}
          </FeedbackBanner>
        </div>
      ) : null}
      {editingSource ? (
        <ProvenanceForm
          action={updateOwnProvenanceAction}
          cancelHref={`/my/submissions/${submission.id}`}
          placeId={submission.id}
          provenance={submission}
          variant="section"
        />
      ) : editing && taxonomy ? (
        <SubmissionForm
          categories={taxonomy.categories}
          cities={taxonomy.cities}
          images={images.map((image) => ({
            altText: image.altText,
            id: image.id,
            isDecorative: image.isDecorative,
            thumbnailUrl: thumbnailUrl(image.storageKey),
          }))}
          labels={labels}
          submission={submission}
        />
      ) : (
        <div className="detail-grid">
          <section className="detail-panel">
            <p className="eyebrow">Public place information</p>
            <h2>Place details</h2>
            <dl>
              <Detail label="City" value={submission.cityName} />
              <Detail label="Category" value={submission.categoryName} />
              <Detail label="Type or cuisine" value={submission.typeLabel} />
              <Detail label="Description" value={submission.description} />
              <Detail label="Address" value={submission.streetAddress} />
              <Detail label="Address Line 2" value={submission.addressLine2} />
              <Detail label="Address city" value={submission.addressCity} />
              <Detail label="Postal code" value={submission.postalCode} />
              <Detail label="Phone number" value={submission.phone} />
              <div className="detail-item">
                <dt>Website and profiles</dt>
                <dd>
                  {primaryLinkEntries(submission).length ? (
                    <PrimaryLinkList place={submission} />
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
              <div className="detail-item">
                <dt>Images</dt>
                <dd>
                  {images.length ? (
                    <SubmissionImageGrid images={images} />
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
              <div className="detail-item">
                <dt>Links</dt>
                <dd>
                  {submission.links.length ? (
                    <PlaceLinkList links={submission.links} />
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
            </dl>
          </section>
          <section className="detail-panel detail-panel--private">
            <p className="eyebrow">Private provenance</p>
            <h2>Recommendation source</h2>
            <p className="detail-panel__note">
              Visible only to you and administrators.
            </p>
            <dl>
              <Detail label="Source" value={submission.sourceName} />
              <Detail label="Source URL" value={submission.sourceUrl} />
              <Detail
                label="Date recommended"
                value={submission.recommendedOn}
              />
              <Detail
                label="Submission notes"
                value={submission.submissionNotes}
              />
            </dl>
          </section>
        </div>
      )}
    </>
  );
}
