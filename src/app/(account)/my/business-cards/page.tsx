import Link from "next/link";

import { EmptyState } from "@/components/ui/empty-state";
import { PageHeading } from "@/components/ui/page-heading";
import { requireCurrentSession } from "@/features/auth/server/session";
import {
  businessCardUrl,
  listOwnBusinessCards,
  type BusinessCardPlace,
} from "@/features/business-cards/server/cards";
import { GalleryTile, PlaceGallery } from "@/features/media/place-gallery";

export default async function MyBusinessCardsPage() {
  const session = await requireCurrentSession("/my/business-cards");
  const places = await listOwnBusinessCards(session.actor);
  const cities = Map.groupBy(places, ({ cityLabel }) => cityLabel);
  const count = places.reduce((total, { cards }) => total + cards.length, 0);

  return (
    <>
      <PageHeading
        description="Every business card you have saved, grouped by city. Only you can see them."
        eyebrow={`Private · ${count} ${count === 1 ? "card" : "cards"}`}
        title="Your business cards"
      />
      {places.length ? (
        [...cities].map(([cityLabel, cityPlaces]) => (
          <section
            aria-label={cityLabel}
            className="business-card-city"
            key={cityLabel}
          >
            <h2>{cityLabel}</h2>
            {cityPlaces.map((place) => (
              <PlaceCards key={place.placeId} place={place} />
            ))}
          </section>
        ))
      ) : (
        <EmptyState
          description="Open any place and choose Add a business card to keep its cards here."
          title="No business cards saved"
        />
      )}
    </>
  );
}

function PlaceCards({ place }: { place: BusinessCardPlace }) {
  const placePath = `/places/${place.placeId}/${place.placeSlug}`;
  return (
    <article className="business-card-place">
      <div className="business-cards__header">
        <h3>
          <Link href={placePath}>{place.placeName}</Link>
        </h3>
        <Link href={`${placePath}/business-cards`}>Manage</Link>
      </div>
      <PlaceGallery
        images={place.cards.map((card, index) => ({
          alt: `Your business card ${index + 1} from ${place.placeName}`,
          caption: null,
          height: card.height,
          id: card.id,
          src: businessCardUrl(card.id),
          unoptimized: true,
          width: card.width,
        }))}
      >
        <div className="business-cards__grid">
          {place.cards.map((card, index) => (
            <GalleryTile
              index={index}
              key={card.id}
              sizes="(max-width: 40rem) 100vw, 18rem"
              variant="card"
            />
          ))}
        </div>
      </PlaceGallery>
    </article>
  );
}
