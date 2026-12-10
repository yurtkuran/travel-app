/**
 * Formats a place's phone number for display and storage. A US number with
 * ten digits (or eleven starting with the country code 1) becomes
 * 123-456-7890, however it was typed. Anything else, including numbers
 * outside the US and US numbers with an extension, is kept as entered.
 */
/**
 * The `tel:` link for a place's phone number. US numbers get the +1 country
 * code so they dial from abroad too.
 */
export function placePhoneHref(phone: string, countryCode: string | null) {
  const dialable = phone.replace(/[^+\d,;#*]/g, "");
  return countryCode === "US" && /^\d{10}$/.test(dialable)
    ? `tel:+1${dialable}`
    : `tel:${dialable}`;
}

export function formatPlacePhone(
  phone: string | null | undefined,
  countryCode: string | null | undefined,
) {
  const trimmed = phone?.trim() ?? "";
  if (!trimmed || countryCode !== "US") return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  const national =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  // Only separators may surround the digits, so "x12" extensions stay put.
  if (national.length !== 10 || /[^\d\s().+-]/.test(trimmed)) return trimmed;
  return `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`;
}
