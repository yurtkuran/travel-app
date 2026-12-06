"use client";

import { useState } from "react";

import { uploadMediaAction } from "./actions";
import { MediaAltFields } from "./media-alt-fields";

/** Adds an image to a place. Upload looks inactive until a field changes. */
export function MediaUploadForm({ placeId }: { placeId: string }) {
  const [isDirty, setIsDirty] = useState(false);

  return (
    <form
      action={uploadMediaAction}
      aria-label="Upload an image"
      className="taxonomy-form media-manager__upload"
      data-dirty={isDirty}
      onChangeCapture={() => setIsDirty(true)}
      onSubmitCapture={() => setIsDirty(false)}
    >
      <input name="placeId" type="hidden" value={placeId} />
      <div className="form-grid form-grid--two">
        <div className="form-field">
          <div className="form-field__label-row">
            <label htmlFor="media-image">Image</label>
            <small id="media-image-hint">JPEG, PNG, or WebP up to 10 MB</small>
          </div>
          <input
            accept="image/jpeg,image/png,image/webp"
            aria-describedby="media-image-hint"
            id="media-image"
            name="image"
            required
            type="file"
          />
        </div>
        <div className="form-field">
          <label htmlFor="media-caption">Caption (optional)</label>
          <input id="media-caption" maxLength={500} name="caption" />
        </div>
        <MediaAltFields />
      </div>
      <div className="taxonomy-form__actions">
        <button className="button-primary button-save" type="submit">
          Upload
        </button>
      </div>
    </form>
  );
}
