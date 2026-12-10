import { linkDomain, placeProfileLinks } from "@/features/places/links";
import type { PrimaryLinkUrls } from "@/features/places/server/management";

/** A place's website, map listing, and profile pages that have a value. */
export function primaryLinkEntries(place: PrimaryLinkUrls) {
  return [
    { label: "Official website", url: place.officialWebsite },
    { label: "Map listing", url: place.mapListing },
    ...placeProfileLinks.map(({ key, label }) => ({ label, url: place[key] })),
  ].flatMap(({ label, url }) => (url ? [{ label, url }] : []));
}

/** A read-only list of a place's website, map listing, and profile pages. */
export function PrimaryLinkList({ place }: { place: PrimaryLinkUrls }) {
  const entries = primaryLinkEntries(place);
  if (!entries.length) return null;
  return (
    <ul className="place-link-list">
      {entries.map(({ label, url }) => (
        <li key={label}>
          <a href={url} rel="noreferrer" target="_blank">
            {label}
          </a>
          <span>{linkDomain(url)}</span>
        </li>
      ))}
    </ul>
  );
}
