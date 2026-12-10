import Link from "next/link";
import { notFound } from "next/navigation";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { PageHeading } from "@/components/ui/page-heading";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireAdminSession } from "@/features/auth/server/session";
import { listActiveLinkLabels } from "@/features/places/server/links";
import { listPlaceMedia } from "@/features/media/server/media";
import { checkPlaceDeletion } from "@/features/places/server/lifecycle";
import { getManagedPlace } from "@/features/places/server/management";
import { getPlaceProvenance } from "@/features/places/server/submissions";
import { ProvenanceForm } from "@/features/places/provenance-form";
import {
  listCategories,
  listCities,
} from "@/features/taxonomy/server/taxonomy";
import {
  publicationAction,
  updatePlaceAction,
  updatePlaceProvenanceAction,
} from "../actions";
import { PlaceForm } from "../place-form";
import { MediaManager } from "../media-manager";
import { PlaceLifecycleMenu } from "../place-lifecycle-menu";
import { PlaceLinksForm } from "../place-links-form";

export default async function EditAdminPlacePage({
  params,
  searchParams,
}: {
  params: Promise<{ placeId: string }>;
  searchParams: Promise<{
    created?: string;
    updated?: string;
    publication?: string;
    media?: string;
    lifecycle?: string;
    links?: string;
    source?: string;
  }>;
}) {
  const { placeId } = await params;
  const query = await searchParams;
  const session = await requireAdminSession();
  const [place, cities, categories, media, labels, deletion, provenance] =
    await Promise.all([
      getManagedPlace(session.actor, placeId),
      listCities(session.actor, { pageSize: 100 }),
      listCategories(session.actor, { pageSize: 100 }),
      listPlaceMedia(placeId, "all"),
      listActiveLinkLabels(),
      checkPlaceDeletion(session.actor, placeId),
      getPlaceProvenance(session.actor, placeId),
    ]);
  if (!place || !deletion) notFound();
  const archived = place.status === "archived";
  // Imported places may sit in the inactive placeholder category, or a
  // category may have been retired; either way one must be chosen first.
  const needsCategory = !categories.items.some(
    ({ id, isActive }) => id === place.categoryId && isActive,
  );
  return (
    <>
      <PageHeading
        action={
          <div className="moderation-actions">
            {place.status === "published" ? (
              <Link
                className="button-secondary"
                href={`/places/${place.id}/${place.slug}`}
              >
                View public page
              </Link>
            ) : null}
            {place.status === "published" ? (
              <FormConfirmationDialog
                action={publicationAction}
                confirmLabel="Unpublish place"
                description="The public page will become unavailable immediately. Reviews and private visits will be preserved, and the place can be republished later."
                fields={{ intent: "unpublish", placeId: place.id }}
                title={`Unpublish ${place.name}?`}
                triggerLabel="Unpublish"
              />
            ) : needsCategory || archived ? null : (
              <form action={publicationAction}>
                <input name="placeId" type="hidden" value={place.id} />
                <input name="intent" type="hidden" value="publish" />
                <button className="button-primary" type="submit">
                  Republish
                </button>
              </form>
            )}
            <PlaceLifecycleMenu
              deletion={deletion}
              placeId={place.id}
              placeName={place.name}
              status={place.status}
            />
          </div>
        }
        divider={false}
        status={
          <StatusBadge
            tone={
              place.status === "published"
                ? "positive"
                : archived
                  ? "neutral"
                  : "warning"
            }
          >
            {place.status}
          </StatusBadge>
        }
        title={place.name}
      />
      {query.created ? (
        <FeedbackBanner>Place created and published.</FeedbackBanner>
      ) : null}
      {query.updated ? <FeedbackBanner>Place updated.</FeedbackBanner> : null}
      {archived ? (
        <FeedbackBanner>
          This place is archived: it is hidden from the public and from the
          Places list, and its history is kept. Restore it from the ⋯ menu to
          publish it again.
        </FeedbackBanner>
      ) : null}
      {query.lifecycle === "restored" ? (
        <FeedbackBanner>Place restored as unpublished.</FeedbackBanner>
      ) : null}
      {query.lifecycle === "blocked" ? (
        <FeedbackBanner tone="error">
          The place could not be deleted because other records now depend on it.
          Archive it instead.
        </FeedbackBanner>
      ) : null}
      {needsCategory && !archived ? (
        <FeedbackBanner tone="error">
          Choose a category for this place and save before publishing it. Its
          current category, {place.categoryName}, is not available to the
          public.
        </FeedbackBanner>
      ) : null}
      {query.publication && query.publication !== "needs-category" ? (
        <FeedbackBanner>Place {query.publication}.</FeedbackBanner>
      ) : null}
      {query.media === "invalid" ? (
        <FeedbackBanner tone="error">
          Upload a valid JPEG, PNG, or WebP image no larger than 10 MB and
          provide alternative text or mark it decorative.
        </FeedbackBanner>
      ) : null}
      {query.media && query.media !== "invalid" ? (
        <FeedbackBanner>Image {query.media}.</FeedbackBanner>
      ) : null}
      {query.links === "updated" ? (
        <FeedbackBanner>Links updated.</FeedbackBanner>
      ) : null}
      {query.source === "updated" ? (
        <FeedbackBanner>How you found it updated.</FeedbackBanner>
      ) : null}
      {query.links === "invalid" ? (
        <FeedbackBanner tone="error">
          The links could not be saved. Give every link a label and a public
          HTTPS URL.
        </FeedbackBanner>
      ) : null}
      <PlaceForm
        action={updatePlaceAction}
        categories={categories.items}
        cities={cities.items}
        place={place}
        submitLabel="Save"
      />
      <PlaceLinksForm labels={labels} links={place.links} placeId={place.id} />
      <MediaManager items={media} placeId={place.id} />
      <ProvenanceForm
        action={updatePlaceProvenanceAction}
        placeId={place.id}
        provenance={provenance}
        variant="card"
      />
    </>
  );
}
