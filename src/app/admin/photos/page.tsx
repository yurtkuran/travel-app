import Link from "next/link";

import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { PageHeading } from "@/components/ui/page-heading";
import { requireAdminSession } from "@/features/auth/server/session";
import { mediaPolicy } from "@/features/media/policy";
import {
  listPendingVisitPhotos,
  visitPhotoUrl,
} from "@/features/visits/server/photos";

import { MediaAltFields } from "../places/media-alt-fields";
import { approveVisitPhotoAction, rejectVisitPhotoAction } from "./actions";

export default async function AdminVisitPhotosPage({
  searchParams,
}: {
  searchParams: Promise<{ decision?: string; error?: string }>;
}) {
  const session = await requireAdminSession();
  const query = await searchParams;
  const photos = await listPendingVisitPhotos(session.actor);

  return (
    <>
      <PageHeading
        description={`Photos people suggested from their visits. Approving one adds a copy to the place's public gallery (up to ${mediaPolicy.maximumImagesPerPlace} images); the visitor keeps their own copy either way.`}
        eyebrow="Community moderation"
        title="Photo suggestions"
      />
      {query.decision ? (
        <FeedbackBanner>Photo {query.decision}.</FeedbackBanner>
      ) : null}
      {query.error ? (
        <FeedbackBanner tone="error">{query.error}.</FeedbackBanner>
      ) : null}
      {photos.length ? (
        <div className="media-grid">
          {photos.map((photo) => (
            <article className="media-card" key={photo.id}>
              {/* Pending photos are private, so they skip the optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt={`Suggested photo of ${photo.placeName}`}
                height={240}
                src={visitPhotoUrl(photo.id, "thumbnail")}
                width={240}
              />
              <div className="media-card__body">
                <strong>
                  <Link href={`/places/${photo.placeId}/${photo.placeSlug}`}>
                    {photo.placeName}
                  </Link>
                </strong>
                <p className="media-card__meta">
                  From {photo.userName}&apos;s visit on {photo.visitedOn}
                </p>
              </div>
              <div className="media-card__actions">
                <FormConfirmationDialog
                  action={approveVisitPhotoAction}
                  confirmLabel="Approve and publish"
                  description="Describe the photo for people using screen readers. A copy joins the end of the place's gallery."
                  eyebrow="Approve photo"
                  fields={{ photoId: photo.id }}
                  title={`Add this photo to ${photo.placeName}?`}
                  triggerLabel="Approve"
                  variant="secondary"
                >
                  <div className="form-grid media-details-form">
                    <div className="form-field">
                      <label htmlFor={`photo-caption-${photo.id}`}>
                        Caption (optional)
                      </label>
                      <input
                        id={`photo-caption-${photo.id}`}
                        maxLength={500}
                        name="caption"
                      />
                    </div>
                    <MediaAltFields idPrefix={`photo-${photo.id}`} />
                  </div>
                </FormConfirmationDialog>
                <FormConfirmationDialog
                  action={rejectVisitPhotoAction}
                  confirmLabel="Reject suggestion"
                  description="The photo stays private to the person who took it and will not appear publicly."
                  fields={{ photoId: photo.id }}
                  title="Reject this photo suggestion?"
                  triggerLabel="Reject"
                />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          description="When someone suggests a visit photo for a public gallery, it appears here."
          title="No photos to review"
        />
      )}
    </>
  );
}
