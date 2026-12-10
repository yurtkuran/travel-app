"use client";

import { useEffect, useId, useRef, useState } from "react";

import { mediaPolicy } from "@/features/media/policy";

interface Selected {
  file: File;
  url: string;
}

export interface SubmissionImage {
  altText: string | null;
  id: string;
  isDecorative: boolean;
  thumbnailUrl: string;
}

/**
 * Chooses images for a place submission. Each chosen file shows a preview
 * with its own alternative text, or a "decorative" checkbox. Files are sent
 * as `images`, with `imageAlt:n` and `imageDecorative:n` for the n-th file.
 * Existing images can be marked for removal, sent as `removeImage` values.
 */
export function SubmissionImagePicker({
  existing,
  error,
}: {
  existing: SubmissionImage[];
  error?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const inputId = useId();
  const errorId = useId();
  const [selected, setSelected] = useState<Selected[]>([]);
  const [decorative, setDecorative] = useState<Record<number, boolean>>({});
  const room = mediaPolicy.maximumImagesPerPlace - existing.length;
  const maximum = Math.min(mediaPolicy.maximumImagesPerSubmissionSave, room);
  const tooMany = selected.length > maximum;

  // Release the preview URLs when the selection changes or the form unmounts.
  useEffect(
    () => () => selected.forEach(({ url }) => URL.revokeObjectURL(url)),
    [selected],
  );

  useEffect(() => {
    inputRef.current?.setCustomValidity(
      tooMany
        ? `Choose at most ${maximum} image${maximum === 1 ? "" : "s"}`
        : "",
    );
  }, [maximum, tooMany]);

  // React resets the form after it is sent; clear the previews to match.
  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const clear = () => {
      setSelected([]);
      setDecorative({});
    };
    form.addEventListener("reset", clear);
    return () => form.removeEventListener("reset", clear);
  }, []);

  const showFiles = (files: FileList | null) => {
    setDecorative({});
    setSelected(
      Array.from(files ?? []).map((file) => ({
        file,
        url: URL.createObjectURL(file),
      })),
    );
  };

  const removeAt = (index: number) => {
    const input = inputRef.current;
    if (!input?.files) return;
    const remaining = new DataTransfer();
    Array.from(input.files)
      .filter((_, position) => position !== index)
      .forEach((file) => remaining.items.add(file));
    input.files = remaining.files;
    showFiles(input.files);
  };

  return (
    <div className="submission-images">
      {existing.length ? (
        <ul className="submission-images__existing">
          {existing.map((image, index) => (
            <li key={image.id}>
              {/* An unpublished image, served privately to its submitter. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt={image.altText ?? ""} src={image.thumbnailUrl} />
              <label className="checkbox-field">
                <input name="removeImage" type="checkbox" value={image.id} />
                Remove image {index + 1}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {maximum > 0 ? (
        <div className="visit-photo-picker">
          <label htmlFor={inputId}>Add images (optional)</label>
          <input
            accept={mediaPolicy.acceptedMimeTypes.join(",")}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
            aria-invalid={Boolean(error)}
            id={inputId}
            multiple
            name="images"
            onChange={(event) => showFiles(event.target.files)}
            ref={inputRef}
            type="file"
          />
          <small
            className={
              tooMany
                ? "visit-photo-picker__hint visit-photo-picker__hint--error"
                : "visit-photo-picker__hint"
            }
            id={hintId}
          >
            {tooMany
              ? `Too many images: choose at most ${maximum}.`
              : `Up to ${maximum} image${maximum === 1 ? "" : "s"} at a time; JPEG, PNG, or WebP up to 10 MB each. Images are published with the place after review.`}
          </small>
          {error ? (
            <p className="field-error" id={errorId}>
              {error}
            </p>
          ) : null}
          {selected.length ? (
            <ul className="visit-photo-picker__list">
              {selected.map(({ file, url }, index) => (
                <li key={url}>
                  {/* A local preview of the chosen file, before upload. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img alt="" src={url} />
                  <div className="submission-images__fields">
                    <span className="visit-photo-picker__name">
                      {file.name}
                    </span>
                    <label>
                      Alternative text
                      <input
                        disabled={decorative[index]}
                        maxLength={500}
                        name={`imageAlt:${index}`}
                        placeholder="What the image shows"
                        required={!decorative[index]}
                      />
                    </label>
                    <label className="checkbox-field">
                      <input
                        checked={decorative[index] ?? false}
                        name={`imageDecorative:${index}`}
                        onChange={(event) =>
                          setDecorative((current) => ({
                            ...current,
                            [index]: event.target.checked,
                          }))
                        }
                        type="checkbox"
                      />
                      Decorative (no alternative text needed)
                    </label>
                  </div>
                  <button
                    aria-label={`Remove ${file.name}`}
                    className="button-secondary"
                    onClick={() => removeAt(index)}
                    type="button"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="visit-photo-picker__hint">
          This place has the most images allowed (
          {mediaPolicy.maximumImagesPerPlace}). Remove one to add another.
        </p>
      )}
    </div>
  );
}
