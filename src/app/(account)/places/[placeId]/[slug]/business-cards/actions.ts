"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireCurrentSession } from "@/features/auth/server/session";
import {
  addBusinessCards,
  deleteBusinessCard,
  moveBusinessCard,
} from "@/features/business-cards/server/cards";
import { MediaValidationError } from "@/features/media/policy";

function placePaths(formData: FormData) {
  const placeId = String(formData.get("placeId") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const place = `/places/${placeId}/${slug}`;
  return { cards: `${place}/business-cards`, place, placeId };
}

/** Refreshes every page that shows the cards, then returns to the list. */
function finish(paths: ReturnType<typeof placePaths>, result: string) {
  revalidatePath(paths.place);
  revalidatePath("/my/business-cards");
  redirect(`${paths.cards}?${result}`);
}

export async function addBusinessCardsAction(formData: FormData) {
  const paths = placePaths(formData);
  const session = await requireCurrentSession(paths.cards);
  const files = formData
    .getAll("cards")
    .filter((value): value is File => value instanceof File && value.size > 0);
  try {
    await addBusinessCards(
      session.actor,
      paths.placeId,
      await Promise.all(
        files.map(async (file) => ({
          contents: Buffer.from(await file.arrayBuffer()),
          mimeType: file.type,
        })),
      ),
    );
  } catch (error) {
    if (error instanceof MediaValidationError) {
      redirect(`${paths.cards}?error=invalid`);
    }
    throw error;
  }
  finish(paths, "added=true");
}

export async function moveBusinessCardAction(formData: FormData) {
  const paths = placePaths(formData);
  const session = await requireCurrentSession(paths.cards);
  const direction =
    formData.get("direction") === "earlier" ? "earlier" : "later";
  await moveBusinessCard(
    session.actor,
    String(formData.get("cardId") ?? ""),
    direction,
  );
  finish(paths, "moved=true");
}

export async function deleteBusinessCardAction(formData: FormData) {
  const paths = placePaths(formData);
  const session = await requireCurrentSession(paths.cards);
  await deleteBusinessCard(session.actor, String(formData.get("cardId") ?? ""));
  finish(paths, "deleted=true");
}
