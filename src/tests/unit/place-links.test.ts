import { describe, expect, test } from "vitest";

import {
  isProfileUrl,
  placeProfileLinks,
  profileInputPattern,
  withHttps,
} from "@/features/places/links";

const domain = (key: string) =>
  placeProfileLinks.find((profile) => profile.key === key)!.domain;

describe("withHttps", () => {
  test("adds https:// to an address typed without a scheme", () => {
    expect(withHttps("www.google.com")).toBe("https://www.google.com");
    expect(withHttps("  yelp.com/biz/place ")).toBe(
      "https://yelp.com/biz/place",
    );
    expect(withHttps("//example.com")).toBe("https://example.com");
  });

  test("upgrades http addresses to https", () => {
    expect(withHttps("http://www.facebook.com/Place.Name")).toBe(
      "https://www.facebook.com/Place.Name",
    );
    expect(withHttps(" HTTP://example.com/a ")).toBe("https://example.com/a");
  });

  test("keeps addresses that already name a scheme", () => {
    expect(withHttps("https://example.com")).toBe("https://example.com");
    expect(withHttps("HTTPS://example.com")).toBe("HTTPS://example.com");
    // Left unchanged so validation rejects them.
    expect(withHttps("javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(withHttps("mailto:someone@example.com")).toBe(
      "mailto:someone@example.com",
    );
  });

  test("leaves an empty value empty", () => {
    expect(withHttps("   ")).toBe("");
  });
});

describe("profile links", () => {
  test("accept the site and its subdomains only", () => {
    expect(isProfileUrl(domain("yelp"), "https://www.yelp.com/biz/a")).toBe(
      true,
    );
    expect(isProfileUrl(domain("yelp"), "https://yelp.co.uk/biz/a")).toBe(true);
    expect(isProfileUrl(domain("facebook"), "https://m.facebook.com/a")).toBe(
      true,
    );
    expect(isProfileUrl(domain("youtube"), "https://youtu.be/abc")).toBe(true);
    expect(isProfileUrl(domain("yelp"), "https://yelp.com.example.io/a")).toBe(
      false,
    );
    expect(isProfileUrl(domain("yelp"), "https://notyelp.com/a")).toBe(false);
    expect(isProfileUrl(domain("instagram"), "not a url")).toBe(false);
  });

  test("build browser patterns that allow a missing or http scheme", () => {
    for (const { domain: site, placeholder } of placeProfileLinks) {
      // Browsers compile the pattern attribute with the v flag, anchored.
      const pattern = new RegExp(`^(?:${profileInputPattern(site)})$`, "v");
      expect(pattern.test(placeholder)).toBe(true);
      expect(pattern.test(`https://${placeholder}`)).toBe(true);
      expect(pattern.test(`http://${placeholder}`)).toBe(true);
      expect(pattern.test(`ftp://${placeholder}`)).toBe(false);
      expect(pattern.test("https://example.com/page")).toBe(false);
    }
  });
});
