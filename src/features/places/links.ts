// Shared (client-safe) definitions for a place's labelled links.

export const maximumLinksPerPlace = 20;
export const maximumLinkLabelLength = 40;
export const maximumLinkTitleLength = 160;

export interface LinkLabelOption {
  id: string;
  name: string;
}

/** A labelled link as submitted by a form or stored in a proposal. */
export interface PlaceLinkValue {
  /** Shared label, when the link uses one. */
  labelId: string | null;
  /** Custom label text that has not yet joined the shared list. */
  label: string | null;
  url: string;
  title: string | null;
}

/** A labelled link ready for display. */
export interface PlaceLinkDisplay extends PlaceLinkValue {
  /** The shared label's name, or the custom label text. */
  labelName: string;
}

export function linkDomain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Adds "https://" to a URL typed without a scheme ("www.example.com") and
 * upgrades "http://", as older and copied addresses often use it. Any other
 * scheme is left alone so validation can reject it.
 */
export function withHttps(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^http:\/\//i.test(trimmed)) return `https://${trimmed.slice(7)}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (/^(javascript|data|vbscript|file|mailto|tel):/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

/**
 * A place's review and social pages, each stored once as its own link type.
 * `domain` is a regular expression for the site's host, used both to check
 * the address on the server and as the input's pattern in the browser.
 */
export const placeProfileLinks = [
  {
    domain: String.raw`yelp\.[a-z]{2,3}(\.[a-z]{2})?`,
    key: "yelp",
    label: "Yelp",
    placeholder: "www.yelp.com/biz/place-name",
  },
  {
    domain: String.raw`(facebook|fb)\.com`,
    key: "facebook",
    label: "Facebook",
    placeholder: "www.facebook.com/placename",
  },
  {
    domain: String.raw`instagram\.com`,
    key: "instagram",
    label: "Instagram",
    placeholder: "www.instagram.com/placename",
  },
  {
    domain: String.raw`(youtube\.com|youtu\.be)`,
    key: "youtube",
    label: "YouTube",
    placeholder: "www.youtube.com/@placename",
  },
  {
    domain: String.raw`linkedin\.com`,
    key: "linkedin",
    label: "LinkedIn",
    placeholder: "www.linkedin.com/company/placename",
  },
] as const;

export type PlaceProfileKey = (typeof placeProfileLinks)[number]["key"];
export type PlaceProfileUrls = Record<PlaceProfileKey, string | null>;

/**
 * The input pattern for a profile field. The scheme may be left off, and
 * "http://" is allowed because it is upgraded to "https://" before saving.
 */
export function profileInputPattern(domain: string) {
  return String.raw`([hH][tT][tT][pP][sS]?:\/\/)?([A-Za-z0-9\-]+\.)*${domain}([\/?#].*)?`;
}

/** Whether an https URL is on the profile's site (or one of its subdomains). */
export function isProfileUrl(domain: string, url: string) {
  try {
    const { hostname } = new URL(url);
    return new RegExp(String.raw`^([a-z0-9-]+\.)*${domain}$`, "i").test(
      hostname.replace(/\.$/, ""),
    );
  } catch {
    return false;
  }
}
