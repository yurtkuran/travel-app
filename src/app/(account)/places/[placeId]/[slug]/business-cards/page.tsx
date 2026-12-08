import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { PageHeading } from "@/components/ui/page-heading";
import { requireCurrentSession } from "@/features/auth/server/session";
import {
  businessCardUrl,
  listOwnPlaceBusinessCards,
} from "@/features/business-cards/server/cards";
import { mediaPolicy } from "@/features/media/policy";
import { GalleryTile, PlaceGallery } from "@/features/media/place-gallery";
import { getVisitPlace } from "@/features/visits/server/visits";

import {
  addBusinessCardsAction,
  deleteBusinessCardAction,
  moveBusinessCardAction,
} from "./actions";

export default async function PlaceBusinessCardsPage({
  params,
  searchParams,
}: {
  params: Promise<{ placeId: string; slug: string }>;
  searchParams: Promise<{
    added?: string;
    deleted?: string;
    error?: string;
    moved?: string;
  }>;
}) {
  const { placeId, slug } = await params;
  const query = await searchParams;
  const session = await requireCurrentSession(
    `/places/${placeId}/${slug}/business-cards`,
  );
  const place = await getVisitPlace(placeId);
  if (!place) notFound();
  if (place.slug !== slug) {
    redirect(`/places/${place.id}/${place.slug}/business-cards`);
  }
  const cards = await listOwnPlaceBusinessCards(session.actor, place.id);
  const room = mediaPolicy.maximumBusinessCardsPerPlace - cards.length;
  const fields = { placeId: place.id, slug: place.slug };

  return (
    <>
      <PageHeading
        action={
          <Link
            className="button-secondary"
            href={`/places/${place.id}/${place.slug}`}
          >
            Back to place
          </Link>
        }
        description={`Cards you picked up at ${place.name}. Only you can see them.`}
        eyebrow="Your business cards"
        title={place.name}
      />
      {query.added ? (
        <FeedbackBanner>Business card saved.</FeedbackBanner>
      ) : null}
      {query.moved ? (
        <FeedbackBanner>Card order updated.</FeedbackBanner>
      ) : null}
      {query.deleted ? (
        <FeedbackBanner>Business card removed.</FeedbackBanner>
      ) : null}
      {query.error === "invalid" ? (
        <FeedbackBanner tone="error">
          The card was not saved. Cards must be JPEG, PNG, or WebP images no
          larger than 10 MB, with at most{" "}
          {mediaPolicy.maximumBusinessCardsPerPlace} per place.
        </FeedbackBanner>
      ) : null}
      <div className="visit-layout">
        <section className="detail-panel">
          <p className="eyebrow">Add cards</p>
          <h2>Save a business card</h2>
          {room > 0 ? (
            <form action={addBusinessCardsAction} className="stacked-form">
              <input name="placeId" type="hidden" value={place.id} />
              <input name="slug" type="hidden" value={place.slug} />
              <label>
                Card images
                <input
                  accept="image/jpeg,image/png,image/webp"
                  aria-describedby="business-card-hint"
                  multiple
                  name="cards"
                  required
                  type="file"
                />
              </label>
              <small className="business-card-hint" id="business-card-hint">
                Up to {room} more; JPEG, PNG, or WebP up to 10 MB each. Add the
                front first, then the back. You can reorder them afterwards.
              </small>
              <button className="button-primary" type="submit">
                Save cards
              </button>
            </form>
          ) : (
            <p>
              You have saved the most cards allowed for one place (
              {mediaPolicy.maximumBusinessCardsPerPlace}). Remove one to add
              another.
            </p>
          )}
        </section>
        <section>
          <p className="eyebrow">Saved · {cards.length}</p>
          <h2>Your cards for this place</h2>
          {cards.length ? (
            <PlaceGallery
              images={cards.map((card, index) => ({
                alt: `Business card ${index + 1} from ${place.name}`,
                caption: null,
                height: card.height,
                id: card.id,
                src: businessCardUrl(card.id),
                unoptimized: true,
                width: card.width,
              }))}
            >
              <ol className="business-card-list">
                {cards.map((card, index) => (
                  <li key={card.id}>
                    <GalleryTile index={index} sizes="18rem" variant="card" />
                    <div className="business-card-list__actions">
                      {index > 0 ? (
                        <form action={moveBusinessCardAction}>
                          <input
                            name="placeId"
                            type="hidden"
                            value={place.id}
                          />
                          <input name="slug" type="hidden" value={place.slug} />
                          <input name="cardId" type="hidden" value={card.id} />
                          <input
                            name="direction"
                            type="hidden"
                            value="earlier"
                          />
                          <button
                            aria-label={`Move card ${index + 1} earlier`}
                            className="button-secondary"
                            type="submit"
                          >
                            Move earlier
                          </button>
                        </form>
                      ) : null}
                      {index < cards.length - 1 ? (
                        <form action={moveBusinessCardAction}>
                          <input
                            name="placeId"
                            type="hidden"
                            value={place.id}
                          />
                          <input name="slug" type="hidden" value={place.slug} />
                          <input name="cardId" type="hidden" value={card.id} />
                          <input name="direction" type="hidden" value="later" />
                          <button
                            aria-label={`Move card ${index + 1} later`}
                            className="button-secondary"
                            type="submit"
                          >
                            Move later
                          </button>
                        </form>
                      ) : null}
                      <FormConfirmationDialog
                        action={deleteBusinessCardAction}
                        confirmLabel="Remove card"
                        description="This permanently deletes the card image."
                        fields={{ ...fields, cardId: card.id }}
                        title={`Remove card ${index + 1}?`}
                        triggerLabel={`Remove card ${index + 1}`}
                      />
                    </div>
                  </li>
                ))}
              </ol>
            </PlaceGallery>
          ) : (
            <EmptyState
              description="Photograph or scan a card from this place to keep its details with you."
              title="No business cards yet"
            />
          )}
        </section>
      </div>
    </>
  );
}
