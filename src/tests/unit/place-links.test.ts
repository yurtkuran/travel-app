import { describe, expect, test } from "vitest";

import { withHttps } from "@/features/places/links";

describe("withHttps", () => {
  test("adds https:// to an address typed without a scheme", () => {
    expect(withHttps("www.google.com")).toBe("https://www.google.com");
    expect(withHttps("  yelp.com/biz/place ")).toBe(
      "https://yelp.com/biz/place",
    );
    expect(withHttps("//example.com")).toBe("https://example.com");
  });

  test("keeps addresses that already name a scheme", () => {
    expect(withHttps("https://example.com")).toBe("https://example.com");
    expect(withHttps("HTTPS://example.com")).toBe("HTTPS://example.com");
    // Left unchanged so validation rejects them.
    expect(withHttps("http://example.com")).toBe("http://example.com");
    expect(withHttps("javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(withHttps("mailto:someone@example.com")).toBe(
      "mailto:someone@example.com",
    );
  });

  test("leaves an empty value empty", () => {
    expect(withHttps("   ")).toBe("");
  });
});
