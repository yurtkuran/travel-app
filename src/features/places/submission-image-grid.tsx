import { thumbnailUrl, type MediaItem } from "@/features/media/server/media";

/** Thumbnails of a submission's images, in display order. */
export function SubmissionImageGrid({ images }: { images: MediaItem[] }) {
  if (!images.length) return null;
  return (
    <ul className="submission-images__existing">
      {images.map((image, index) => (
        <li key={image.id}>
          {/* Unpublished images are served privately, so skip optimization. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt={image.altText ?? ""} src={thumbnailUrl(image.storageKey)} />
          {index === 0 ? <small>Cover image</small> : null}
        </li>
      ))}
    </ul>
  );
}
