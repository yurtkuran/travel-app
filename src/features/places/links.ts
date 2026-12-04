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
 * Adds "https://" to a URL typed without a scheme ("www.example.com"). A value
 * that already names a scheme is left alone so validation can reject it.
 */
export function withHttps(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (/^(javascript|data|vbscript|file|mailto|tel):/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `https://${trimmed}`;
}
