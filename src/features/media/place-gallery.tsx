"use client";

import {
  faChevronLeft,
  faChevronRight,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Image from "next/image";
import { createContext, useContext, useEffect, useRef, useState } from "react";

export interface GalleryImage {
  alt: string;
  /** A short label on the tile, such as "Only you" for a private photo. */
  badge?: string;
  caption: string | null;
  height: number;
  id: string;
  src: string;
  /** Serve the file as is; needed for images behind a sign-in check. */
  unoptimized?: boolean;
  width: number;
}

const GalleryContext = createContext<{
  images: GalleryImage[];
  open: (index: number) => void;
} | null>(null);

function useGallery() {
  const gallery = useContext(GalleryContext);
  if (!gallery) throw new Error("GalleryTile must be inside PlaceGallery");
  return gallery;
}

/**
 * Holds a place's images and the viewer that opens when one is clicked. The
 * tiles can sit anywhere among the children, such as the cover above the
 * details and the rest below them.
 */
export function PlaceGallery({
  children,
  images,
}: {
  children: React.ReactNode;
  images: GalleryImage[];
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const count = images.length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (index !== null && dialog && !dialog.open) dialog.showModal();
  }, [index]);

  const step = (by: number) =>
    setIndex((current) =>
      current === null ? current : (current + by + count) % count,
    );
  const image = index === null ? null : images[index];

  return (
    <GalleryContext.Provider value={{ images, open: setIndex }}>
      {children}
      <dialog
        aria-label="Image viewer"
        className="lightbox"
        onClose={() => setIndex(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") step(-1);
          else if (event.key === "ArrowRight") step(1);
          else return;
          event.preventDefault();
        }}
        ref={dialogRef}
      >
        {image ? (
          <div
            className="lightbox__stage"
            // A click on the dark space around the image closes the viewer.
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                dialogRef.current?.close();
              }
            }}
          >
            <figure className="lightbox__figure">
              <Image
                alt={image.alt}
                height={image.height}
                key={image.id}
                sizes="100vw"
                src={image.src}
                unoptimized={image.unoptimized}
                width={image.width}
              />
              <figcaption>
                {image.caption ? <span>{image.caption}</span> : null}
                {image.badge ? <span>{image.badge}</span> : null}
                {count > 1 ? (
                  <span className="lightbox__count">
                    {index! + 1} / {count}
                  </span>
                ) : null}
              </figcaption>
            </figure>
            <button
              aria-label="Close"
              className="lightbox__button lightbox__close"
              onClick={() => dialogRef.current?.close()}
              type="button"
            >
              <FontAwesomeIcon icon={faXmark} />
            </button>
            {count > 1 ? (
              <>
                <button
                  aria-label="Previous image"
                  className="lightbox__button lightbox__previous"
                  onClick={() => step(-1)}
                  type="button"
                >
                  <FontAwesomeIcon icon={faChevronLeft} />
                </button>
                <button
                  aria-label="Next image"
                  className="lightbox__button lightbox__next"
                  onClick={() => step(1)}
                  type="button"
                >
                  <FontAwesomeIcon icon={faChevronRight} />
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </dialog>
    </GalleryContext.Provider>
  );
}

/** One image; the caption shows on hover, and a click opens the viewer. */
export function GalleryTile({
  index,
  priority = false,
  sizes,
  variant = "tile",
}: {
  index: number;
  priority?: boolean;
  sizes: string;
  variant?: "card" | "cover" | "tile";
}) {
  const { images, open } = useGallery();
  const image = images[index];
  if (!image) return null;

  return (
    <figure className={`gallery-tile gallery-tile--${variant}`}>
      <Image
        alt={image.alt}
        height={image.height}
        priority={priority}
        sizes={sizes}
        src={image.src}
        unoptimized={image.unoptimized}
        width={image.width}
      />
      {image.badge ? (
        <span className="gallery-tile__badge">{image.badge}</span>
      ) : null}
      <button
        aria-label={`View image ${index + 1} of ${images.length} larger`}
        className="gallery-tile__open"
        onClick={() => open(index)}
        type="button"
      />
      {image.caption ? <figcaption>{image.caption}</figcaption> : null}
    </figure>
  );
}
