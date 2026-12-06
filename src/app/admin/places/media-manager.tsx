import { faAnglesLeft, faAnglesRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Image from "next/image";

import { mediaPolicy } from "@/features/media/policy";
import { thumbnailUrl, type MediaItem } from "@/features/media/server/media";

import { moveMediaAction } from "./actions";
import { MediaCardMenu } from "./media-card-menu";
import { MediaUploadForm } from "./media-upload-form";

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
                {index === 0 ? <strong>Cover image</strong> : null}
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
                <MediaCardMenu
                  item={item}
                  name={index === 0 ? "the cover image" : `image ${index + 1}`}
                  placeId={placeId}
                />
              </div>
            </article>
          ))}
        </div>
      ) : null}
      <MediaUploadForm placeId={placeId} />
    </section>
  );
}
