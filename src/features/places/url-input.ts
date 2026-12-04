import type { FocusEvent } from "react";

import { withHttps } from "@/features/places/links";

/**
 * Props for an uncontrolled web-address input that accepts addresses without
 * "https://" and adds it when the field loses focus. A plain text input is
 * used because the browser's URL type rejects "www.example.com".
 */
export const urlInputProps = {
  autoCapitalize: "none",
  inputMode: "url",
  onBlur: (event: FocusEvent<HTMLInputElement>) => {
    const value = withHttps(event.currentTarget.value);
    if (value !== event.currentTarget.value) event.currentTarget.value = value;
  },
  spellCheck: false,
  type: "text",
} as const;
