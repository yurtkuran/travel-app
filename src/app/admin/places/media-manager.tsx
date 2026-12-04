import { faAnglesLeft, faAnglesRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Image from "next/image";

import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { mediaPolicy } from "@/features/media/policy";
import { thumbnailUrl, type MediaItem } from "@/features/media/server/media";

import {
  deleteMediaAction,
  moveMediaAction,
  replaceMediaAction,
  uploadMediaAction,
} from "./actions";

export function MediaManager({
  items,
  placeId,
}: {
  items: MediaItem[];
  placeId: string;
}) {
  return (
    <section className="media-manager">
      <div className="management-list__heading">
        <h2>
          Place Images{" "}
          <span className="media-manager__count">
            {items.length}/{mediaPolicy.maximumImagesPerPlace}
          </span>
        </h2>
        <p className="media-manager__note">
          The first image is the public cover.
        </p>
      </div>
      {items.length ? (
        <div className="media-grid">
          {items.map((item, index) => (
            <article className="media-card" key={item.id}>
              <Image
                alt={item.altText ?? ""}
                height={240}
                src={thumbnailUrl(item.storageKey)}
                unoptimized
                width={240}
              />
              <div className="media-card__body">
                <strong>
                  {index === 0 ? "Cover image" : `Image ${index + 1}`}
                </strong>
                {item.caption ? <p>{item.caption}</p> : null}
                <p className="media-card__meta">
                  {item.isDecorative
                    ? "Decorative"
                    : `Alt text: ${item.altText ?? ""}`}
                </p>
              </div>
              <div className="media-card__actions">
                {items.length > 1 ? (
                  <>
                    <form action={moveMediaAction}>
                      <input name="placeId" type="hidden" value={placeId} />
                      <input name="mediaId" type="hidden" value={item.id} />
                      <input name="direction" type="hidden" value="earlier" />
                      <button
                        aria-label="Move left"
                        className="button-secondary button-icon"
                        disabled={index === 0}
                        title="Move left"
                        type="submit"
                      >
                        <FontAwesomeIcon icon={faAnglesLeft} />
                      </button>
                    </form>
                    <form action={moveMediaAction}>
                      <input name="placeId" type="hidden" value={placeId} />
                      <input name="mediaId" type="hidden" value={item.id} />
                      <input name="direction" type="hidden" value="later" />
                      <button
                        aria-label="Move right"
                        className="button-secondary button-icon"
                        disabled={index === items.length - 1}
                        title="Move right"
                        type="submit"
                      >
                        <FontAwesomeIcon icon={faAnglesRight} />
                      </button>
                    </form>
                  </>
                ) : null}
                <FormConfirmationDialog
                  action={replaceMediaAction}
                  confirmLabel="Replace image"
                  description="Choose a JPEG, PNG, or WebP up to 10 MB. The caption, alternative text, and position stay the same."
                  eyebrow="Replace image"
                  fields={{ mediaId: item.id, placeId }}
                  title={`Replace ${index === 0 ? "the cover image" : `image ${index + 1}`}`}
                  triggerLabel="Replace"
                  variant="secondary"
                >
                  <div className="form-field confirmation-dialog__field">
                    <label htmlFor={`media-replace-${item.id}`}>
                      New image
                    </label>
                    <input
                      accept="image/jpeg,image/png,image/webp"
                      id={`media-replace-${item.id}`}
                      name="replacement"
                      required
                      type="file"
                    />
                  </div>
                </FormConfirmationDialog>
                <FormConfirmationDialog
                  action={deleteMediaAction}
                  confirmLabel="Remove image"
                  description="This permanently removes the optimized image files and their metadata from the place."
                  fields={{ mediaId: item.id, placeId }}
                  title={`Remove ${index === 0 ? "the cover image" : `image ${index + 1}`}?`}
                  triggerLabel="Remove"
                />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="media-manager__empty">No images have been added.</p>
      )}
      <form
        action={uploadMediaAction}
        className="taxonomy-form media-manager__upload"
      >
        <input name="placeId" type="hidden" value={placeId} />
        <div className="form-grid form-grid--two">
          <div className="form-field">
            <div className="form-field__label-row">
              <label htmlFor="media-image">Image</label>
              <small id="media-image-hint">
                JPEG, PNG, or WebP up to 10 MB
              </small>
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
            <div className="form-field__label-row">
              <label htmlFor="media-alt">Alternative text</label>
              <small id="media-alt-hint">Required unless decorative</small>
            </div>
            <input
              aria-describedby="media-alt-hint"
              id="media-alt"
              maxLength={500}
              name="altText"
            />
          </div>
          <div className="form-field">
            <label htmlFor="media-caption">Caption (optional)</label>
            <input id="media-caption" maxLength={500} name="caption" />
          </div>
          <div className="form-field form-field--checkbox">
            <label className="checkbox-field">
              <input name="isDecorative" type="checkbox" />
              This image is decorative
            </label>
          </div>
        </div>
        <div className="taxonomy-form__actions">
          <button className="button-primary" type="submit">
            Upload image
          </button>
        </div>
      </form>
    </section>
  );
}
