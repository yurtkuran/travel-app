export const mediaPolicy = {
  acceptedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
  /** Business cards a user may keep for one place; adjust freely. */
  maximumBusinessCardsPerPlace: 6,
  displayMaximumPixels: 1600,
  maximumBytes: 10 * 1024 * 1024,
  maximumImagesPerPlace: 12,
  /** Images a submitter may add in one save, keeping uploads under the body limit. */
  maximumImagesPerSubmissionSave: 6,
  /** Photos a user may add to one visit; adjust freely. */
  maximumPhotosPerVisit: 6,
  maximumInputPixels: 40_000_000,
  outputMimeType: "image/webp",
  thumbnailMaximumPixels: 480,
} as const;

export class MediaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaValidationError";
  }
}

export function validateMediaUploadMetadata({
  size,
  type,
}: {
  size: number;
  type: string;
}) {
  if (size <= 0) throw new MediaValidationError("Choose an image to upload");
  if (size > mediaPolicy.maximumBytes) {
    throw new MediaValidationError("Image must be 10 MB or smaller");
  }
  if (!(mediaPolicy.acceptedMimeTypes as readonly string[]).includes(type)) {
    throw new MediaValidationError("Upload a JPEG, PNG, or WebP image");
  }
}
