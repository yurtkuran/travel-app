"use client";

import { useState } from "react";

/**
 * Alternative text and the decorative checkbox exclude each other: typing
 * alt text disables the checkbox, and checking it disables the alt text.
 */
export function MediaAltFields({
  idPrefix = "media",
  initialAltText = "",
  initialIsDecorative = false,
}: {
  /** Keeps ids unique when several forms show these fields. */
  idPrefix?: string;
  initialAltText?: string;
  initialIsDecorative?: boolean;
}) {
  const [altText, setAltText] = useState(initialAltText);
  const [isDecorative, setIsDecorative] = useState(initialIsDecorative);
  const hasAltText = altText.trim() !== "";

  return (
    <>
      <div className="form-field">
        <div className="form-field__label-row">
          <label htmlFor={`${idPrefix}-alt`}>Alternative text</label>
          <small id={`${idPrefix}-alt-hint`}>Required unless decorative</small>
        </div>
        <input
          aria-describedby={`${idPrefix}-alt-hint`}
          disabled={isDecorative}
          id={`${idPrefix}-alt`}
          maxLength={500}
          name="altText"
          onChange={(event) => setAltText(event.target.value)}
          required={!isDecorative}
          value={altText}
        />
      </div>
      <div className="form-field form-field--checkbox">
        <label className="checkbox-field">
          <input
            checked={isDecorative}
            disabled={hasAltText}
            name="isDecorative"
            onChange={(event) => setIsDecorative(event.target.checked)}
            type="checkbox"
          />
          This image is decorative
        </label>
      </div>
    </>
  );
}
