import { linkDomain, type PlaceLinkDisplay } from "@/features/places/links";

/** A read-only list of a place's labelled links. */
export function PlaceLinkList({
  links,
  markCustomLabels = false,
}: {
  links: PlaceLinkDisplay[];
  /** Flag labels that will join the shared list on approval. */
  markCustomLabels?: boolean;
}) {
  if (!links.length) return null;
  return (
    <ul className="place-link-list">
      {links.map((link, index) => (
        <li key={`${index}-${link.url}`}>
          <a href={link.url} rel="noreferrer" target="_blank">
            {link.title ?? link.labelName}
          </a>
          <span>
            {link.title ? link.labelName : linkDomain(link.url)}
            {markCustomLabels && !link.labelId ? " · new label" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}
