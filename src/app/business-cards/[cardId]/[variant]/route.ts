import { NextResponse } from "next/server";

import { getCurrentSession } from "@/features/auth/server/session";
import { getViewableBusinessCardKey } from "@/features/business-cards/server/cards";
import { getMediaStorage } from "@/features/media/server/storage";

/**
 * Serves a business card only to the person who saved it. Everyone else,
 * admins included, gets a 404, so cards are not discoverable.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ cardId: string; variant: string }> },
) {
  const { cardId, variant } = await params;
  if (variant !== "display" && variant !== "thumbnail") {
    return new NextResponse(null, { status: 404 });
  }
  const session = await getCurrentSession();
  const key = await getViewableBusinessCardKey(
    session?.actor ?? null,
    cardId,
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
