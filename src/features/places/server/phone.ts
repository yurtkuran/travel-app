import "server-only";

import type postgres from "postgres";

import { formatPlacePhone } from "@/features/places/phone";

/** Formats `phone` for the country of the place's city. */
export async function formatPhoneForCity(
  transaction: postgres.TransactionSql<Record<string, never>>,
  cityId: string | null | undefined,
  phone: string | null | undefined,
) {
  if (!phone?.trim()) return phone ?? null;
  const [city] = cityId
    ? await transaction<{ countryCode: string | null }[]>`
        select country_code as "countryCode" from cities where id = ${cityId}
      `
    : [];
  return formatPlacePhone(phone, city?.countryCode);
}
