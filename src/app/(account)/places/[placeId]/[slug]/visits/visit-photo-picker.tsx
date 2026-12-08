"use client";

import { useEffect, useId, useRef, useState } from "react";

interface Selected {
  file: File;
  url: string;
}

/**
 * Chooses photos for a visit. Each chosen photo shows a preview with its own
 * "suggest for the public gallery" checkbox and a remove button. Files are
 * submitted as `photos`, and the checkbox for the n-th file as `sharePhoto:n`.
 */
export function VisitPhotoPicker({
  maximum,
  total,
}: {
  /** How many more photos this visit can take. */
  maximum: number;
  /** The visit's photo limit, for the hint text. */
  total: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const inputId = useId();
  const [selected, setSelected] = useState<Selected[]>([]);
  const tooMany = selected.length > maximum;

  // Release the preview URLs when the selection changes or the form unmounts.
  useEffect(
    () => () => selected.forEach(({ url }) => URL.revokeObjectURL(url)),
    [selected],
  );

  useEffect(() => {
    inputRef.current?.setCustomValidity(
      tooMany
        ? `Choose at most ${maximum} photo${maximum === 1 ? "" : "s"}`
        : "",
    );
  }, [maximum, tooMany]);

  const showFiles = (files: FileList | null) =>
    setSelected(
      Array.from(files ?? []).map((file) => ({
        file,
        url: URL.createObjectURL(file),
      })),
    );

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

  if (maximum <= 0) {
    return (
      <p className="visit-photo-picker__hint">
        This visit has the most photos allowed ({total}). Remove one to add
        another.
      </p>
    );
  }

  return (
    <div className="visit-photo-picker">
      <label htmlFor={inputId}>Photos (optional)</label>
      <input
        accept="image/jpeg,image/png,image/webp"
        aria-describedby={hintId}
        id={inputId}
        multiple
        name="photos"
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
          ? `Too many photos: choose at most ${maximum}.`
          : `Up to ${maximum} photo${maximum === 1 ? "" : "s"}; JPEG, PNG, or WebP up to 10 MB each. Photos stay private unless you suggest them and an admin approves.`}
      </small>
      {selected.length ? (
        <ul className="visit-photo-picker__list">
          {selected.map(({ file, url }, index) => (
            <li key={url}>
              {/* A local preview of the chosen file, before upload. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="" src={url} />
              <div>
                <span className="visit-photo-picker__name">{file.name}</span>
                <label className="checkbox-field">
                  <input name={`sharePhoto:${index}`} type="checkbox" />
                  Suggest for the public gallery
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
  );
}
