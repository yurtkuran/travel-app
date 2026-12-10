import { NextResponse } from "next/server";

import { getCurrentSession } from "@/features/auth/server/session";
import { mediaVisibility } from "@/features/media/server/media";
import { getMediaStorage } from "@/features/media/server/storage";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const key = (await params).key.join("/");
  const visibility = await mediaVisibility(
    key,
    async () => (await getCurrentSession())?.actor ?? null,
  );
  if (!visibility) return new NextResponse(null, { status: 404 });
  try {
    const contents = await getMediaStorage().get(key);
    return new NextResponse(new Uint8Array(contents), {
      headers: {
        // Unpublished images must not be kept by shared caches.
        "Cache-Control":
          visibility === "public"
            ? "public, max-age=31536000, immutable"
            : "private, max-age=300",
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
