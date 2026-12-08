import { NextResponse } from "next/server";

import { getCurrentSession } from "@/features/auth/server/session";
import { getMediaStorage } from "@/features/media/server/storage";
import { getViewableVisitPhotoKey } from "@/features/visits/server/photos";

/**
 * Serves a visit photo only to its owner, or to an admin while it awaits
 * review. Everyone else gets a 404, so private photos are not discoverable.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ photoId: string; variant: string }> },
) {
  const { photoId, variant } = await params;
  if (variant !== "display" && variant !== "thumbnail") {
    return new NextResponse(null, { status: 404 });
  }
  const session = await getCurrentSession();
  const key = await getViewableVisitPhotoKey(
    session?.actor ?? null,
    photoId,
    variant,
  );
  if (!key) return new NextResponse(null, { status: 404 });
  try {
    const contents = await getMediaStorage().get(key);
    return new NextResponse(new Uint8Array(contents), {
      headers: {
        // Private: browsers may reuse it briefly, shared caches may not.
        "Cache-Control": "private, max-age=300",
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return new NextResponse(null, { status: 404 });
    }
    throw error;
  }
}
