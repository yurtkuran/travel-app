import type { Metadata } from "next";

import { config as fontAwesomeConfig } from "@fortawesome/fontawesome-svg-core";
import "@fortawesome/fontawesome-svg-core/styles.css";
import "./globals.css";

// The icon CSS is imported above, so Font Awesome must not inject it at runtime.
fontAwesomeConfig.autoAddCss = false;

export const metadata: Metadata = {
  title: {
    default: "TravelTrove",
    template: "%s | TravelTrove",
  },
  description: "A curated collection of places worth remembering.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html data-scroll-behavior="smooth" lang="en">
      <body>{children}</body>
    </html>
  );
}
