import { describe, expect, test } from "vitest";

import { formatPlacePhone, placePhoneHref } from "@/features/places/phone";

describe("formatPlacePhone", () => {
  test.each([
    ["866.845.6742", "866-845-6742"],
    ["(707) 963-9999", "707-963-9999"],
    ["7078122541", "707-812-2541"],
    ["+1 707 812 2541", "707-812-2541"],
    ["1-707-812-2541", "707-812-2541"],
  ])("formats the US number %s", (input, expected) => {
    expect(formatPlacePhone(input, "US")).toBe(expected);
  });

  test.each([["707-812-2541 x12"], ["555-1234"], ["+44 20 7946 0958"]])(
    "keeps the US entry %s as typed",
    (input) => {
      expect(formatPlacePhone(input, "US")).toBe(input);
    },
  );

  test("keeps numbers outside the US as typed", () => {
    expect(formatPlacePhone("+33 1 42 68 53 00", "FR")).toBe(
      "+33 1 42 68 53 00",
    );
    expect(formatPlacePhone("6135550123", "CA")).toBe("6135550123");
    expect(formatPlacePhone("866.845.6742", null)).toBe("866.845.6742");
  });

  test("trims and leaves empty values empty", () => {
    expect(formatPlacePhone("  866.845.6742 ", "US")).toBe("866-845-6742");
    expect(formatPlacePhone("", "US")).toBe("");
    expect(formatPlacePhone(null, "US")).toBe("");
  });
});

describe("placePhoneHref", () => {
  test("adds the +1 code to US numbers", () => {
    expect(placePhoneHref("212-555-0100", "US")).toBe("tel:+12125550100");
    expect(placePhoneHref("+1 212 555 0100", "US")).toBe("tel:+12125550100");
  });

  test("dials other numbers as written", () => {
    expect(placePhoneHref("+33 1 42 68 53 00", "FR")).toBe("tel:+33142685300");
    expect(placePhoneHref("555-1234", "US")).toBe("tel:5551234");
  });
});
