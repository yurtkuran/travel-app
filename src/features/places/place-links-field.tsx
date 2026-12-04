"use client";

import {
  faAnglesDown,
  faAnglesUp,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useId, useRef, useState } from "react";

import {
  maximumLinkLabelLength,
  maximumLinksPerPlace,
  maximumLinkTitleLength,
  type LinkLabelOption,
  type PlaceLinkDisplay,
  type PlaceLinkValue,
  withHttps,
} from "@/features/places/links";

const customOption = "__custom__";

interface Row {
  key: string;
  /** "id:<label id>", "custom:<label text>", or "" when unchosen. */
  label: string;
  title: string;
  url: string;
}

function rowLabel(link: PlaceLinkValue) {
  return link.labelId ? `id:${link.labelId}` : `custom:${link.label ?? ""}`;
}

function toValue(row: Row): PlaceLinkValue {
  const [kind, ...rest] = row.label.split(":");
  const value = rest.join(":");
  return {
    label: kind === "custom" ? value : null,
    labelId: kind === "id" ? value : null,
    title: row.title.trim() || null,
    url: withHttps(row.url),
  };
}

/**
 * An ordered list of labelled links, submitted as JSON in a hidden `links`
 * field. Choosing "Custom…" opens a dialog for a new label, which joins this
 * form's dropdown straight away. Whether it joins the shared list depends on
 * who saves the form, which `customLabelNote` explains.
 */
export function PlaceLinksField({
  actions,
  customLabelNote,
  error,
  initialLinks = [],
  labels,
  onChange,
  variant = "plain",
}: {
  /** Buttons shown at the foot of the card variant. */
  actions?: React.ReactNode;
  customLabelNote: string;
  error?: string;
  initialLinks?: PlaceLinkDisplay[];
  labels: LinkLabelOption[];
  onChange?: () => void;
  /** "card" renders a titled section like the place images manager. */
  variant?: "card" | "plain";
}) {
  const id = useId();
  const nextKey = useRef(initialLinks.length);
  const [rows, setRows] = useState<Row[]>(() =>
    initialLinks.map((link, index) => ({
      key: `link-${index}`,
      label: rowLabel(link),
      title: link.title ?? "",
      url: link.url,
    })),
  );
  // Shared labels, plus any hidden label an existing link still uses.
  const [sharedLabels] = useState<LinkLabelOption[]>(() => {
    const known = new Set(labels.map(({ id: labelId }) => labelId));
    const extra = initialLinks.flatMap((link) =>
      link.labelId && !known.has(link.labelId)
        ? [{ id: link.labelId, name: link.labelName }]
        : [],
    );
    return [...labels, ...extra];
  });
  const [customLabels, setCustomLabels] = useState<string[]>(() => [
    ...new Set(
      initialLinks.flatMap((link) => (link.labelId ? [] : (link.label ?? []))),
    ),
  ]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const customInputRef = useRef<HTMLInputElement>(null);
  const [customRowKey, setCustomRowKey] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);

  const update = (next: Row[]) => {
    setRows(next);
    onChange?.();
  };
  const updateRow = (key: string, change: Partial<Row>) =>
    update(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const addRow = () => {
    nextKey.current += 1;
    update([
      ...rows,
      { key: `link-${nextKey.current}`, label: "", title: "", url: "" },
    ]);
  };
  const removeRow = (key: string) =>
    update(rows.filter((row) => row.key !== key));
  const moveRow = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    [next[index], next[target]] = [next[target]!, next[index]!];
    update(next);
  };

  const openCustomDialog = (key: string) => {
    setCustomRowKey(key);
    setCustomError(null);
    if (customInputRef.current) customInputRef.current.value = "";
    dialogRef.current?.showModal();
  };
  const closeCustomDialog = () => {
    dialogRef.current?.close();
    setCustomRowKey(null);
  };
  const confirmCustomLabel = () => {
    const name = (customInputRef.current?.value ?? "")
      .trim()
      .replace(/\s+/g, " ");
    if (!name) {
      setCustomError("Enter a label.");
      customInputRef.current?.focus();
      return;
    }
    const lower = name.toLowerCase();
    const shared = sharedLabels.find(
      (label) => label.name.toLowerCase() === lower,
    );
    const custom = customLabels.find((label) => label.toLowerCase() === lower);
    let value: string;
    if (shared) value = `id:${shared.id}`;
    else if (custom) value = `custom:${custom}`;
    else {
      setCustomLabels([...customLabels, name]);
      value = `custom:${name}`;
    }
    if (customRowKey) updateRow(customRowKey, { label: value });
    closeCustomDialog();
  };

  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const atLimit = rows.length >= maximumLinksPerPlace;

  const hint =
    "Reviews, articles, and videos about the place. Public HTTPS URLs only.";
  const count = `${rows.length}/${maximumLinksPerPlace}`;
  const hiddenField = (
    <input
      name="links"
      type="hidden"
      value={JSON.stringify(rows.map(toValue))}
    />
  );

  const body = (
    <>
      {rows.length ? (
        <ol className="place-links__list">
          {rows.map((row, index) => {
            const number = index + 1;
            return (
              <li className="place-links__row" key={row.key}>
                <div className="form-field">
                  <label htmlFor={`${id}-${row.key}-label`}>Label</label>
                  <select
                    id={`${id}-${row.key}-label`}
                    onChange={(event) => {
                      if (event.target.value === customOption) {
                        openCustomDialog(row.key);
                        return;
                      }
                      updateRow(row.key, { label: event.target.value });
                    }}
                    required
                    value={row.label}
                  >
                    <option disabled value="">
                      Select a label
                    </option>
                    {sharedLabels.map((label) => (
                      <option key={label.id} value={`id:${label.id}`}>
                        {label.name}
                      </option>
                    ))}
                    {customLabels.map((label) => (
                      <option key={label} value={`custom:${label}`}>
                        {label}
                      </option>
                    ))}
                    <option value={customOption}>Custom…</option>
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor={`${id}-${row.key}-url`}>URL</label>
                  <input
                    aria-describedby={hintId}
                    autoCapitalize="none"
                    id={`${id}-${row.key}-url`}
                    inputMode="url"
                    maxLength={2048}
                    onBlur={() => {
                      const url = withHttps(row.url);
                      if (url !== row.url) updateRow(row.key, { url });
                    }}
                    onChange={(event) =>
                      updateRow(row.key, { url: event.target.value })
                    }
                    placeholder="www.example.com"
                    required
                    spellCheck={false}
                    value={row.url}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor={`${id}-${row.key}-title`}>
                    Title (optional)
                  </label>
                  <input
                    id={`${id}-${row.key}-title`}
                    maxLength={maximumLinkTitleLength}
                    onChange={(event) =>
                      updateRow(row.key, { title: event.target.value })
                    }
                    value={row.title}
                  />
                </div>
                <div className="place-links__actions">
                  {rows.length > 1 ? (
                    <>
                      <button
                        aria-label={`Move link ${number} up`}
                        className="button-secondary button-icon"
                        disabled={index === 0}
                        onClick={() => moveRow(index, -1)}
                        title="Move up"
                        type="button"
                      >
                        <FontAwesomeIcon icon={faAnglesUp} />
                      </button>
                      <button
                        aria-label={`Move link ${number} down`}
                        className="button-secondary button-icon"
                        disabled={index === rows.length - 1}
                        onClick={() => moveRow(index, 1)}
                        title="Move down"
                        type="button"
                      >
                        <FontAwesomeIcon icon={faAnglesDown} />
                      </button>
                    </>
                  ) : null}
                  <button
                    aria-label={`Remove link ${number}`}
                    className="button-secondary button-icon"
                    onClick={() => removeRow(row.key)}
                    title="Remove"
                    type="button"
                  >
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {error ? (
        <p className="field-error" id={errorId}>
          {error}
        </p>
      ) : null}
      <div>
        <button
          className="button-secondary"
          disabled={atLimit}
          onClick={addRow}
          type="button"
        >
          Add link
        </button>
      </div>
    </>
  );

  const dialog = (
    <dialog
      aria-describedby={`${id}-custom-description`}
      aria-labelledby={`${id}-custom-title`}
      className="confirmation-dialog"
      onClose={() => setCustomRowKey(null)}
      ref={dialogRef}
    >
      <div className="confirmation-dialog__content">
        <p className="eyebrow">Custom label</p>
        <h2 id={`${id}-custom-title`}>Add a label</h2>
        <p id={`${id}-custom-description`}>{customLabelNote}</p>
        <div className="form-field confirmation-dialog__field">
          <label htmlFor={`${id}-custom-label`}>Label</label>
          <input
            aria-describedby={customError ? `${id}-custom-error` : undefined}
            aria-invalid={Boolean(customError)}
            id={`${id}-custom-label`}
            maxLength={maximumLinkLabelLength}
            onKeyDown={(event) => {
              // Enter would submit the surrounding place form.
              if (event.key === "Enter") {
                event.preventDefault();
                confirmCustomLabel();
              }
            }}
            ref={customInputRef}
          />
          {customError ? (
            <p className="field-error" id={`${id}-custom-error`}>
              {customError}
            </p>
          ) : null}
        </div>
        <div className="confirmation-dialog__actions">
          <button
            className="button-secondary"
            onClick={closeCustomDialog}
            type="button"
          >
            Cancel
          </button>
          <button
            className="button-primary"
            onClick={confirmCustomLabel}
            type="button"
          >
            Add label
          </button>
        </div>
      </div>
    </dialog>
  );

  if (variant === "card") {
    return (
      <section aria-labelledby={`${id}-heading`} className="media-manager">
        {hiddenField}
        <div className="management-list__heading">
          <h2 id={`${id}-heading`}>
            Place Links <span className="media-manager__count">{count}</span>
          </h2>
          <p className="media-manager__note" id={hintId}>
            {hint}
          </p>
        </div>
        <div className="taxonomy-form place-links">
          {body}
          {actions}
        </div>
        {dialog}
      </section>
    );
  }

  return (
    <div className="place-links">
      {hiddenField}
      <div className="form-field__label-row">
        <h3 className="place-links__title">
          Links <span className="place-links__count">{count}</span>
        </h3>
        <small id={hintId}>{hint}</small>
      </div>
      {body}
      {dialog}
    </div>
  );
}
