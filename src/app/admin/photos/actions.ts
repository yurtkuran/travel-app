"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

import { requireAdminSession } from "@/features/auth/server/session";
import { MediaValidationError } from "@/features/media/policy";
import {
  approveVisitPhoto,
  rejectVisitPhoto,
} from "@/features/visits/server/photos";

export async function approveVisitPhotoAction(formData: FormData) {
  const session = await requireAdminSession();
  let placeId: string;
  try {
    ({ placeId } = await approveVisitPhoto(
      session.actor,
      String(formData.get("photoId") ?? ""),
      {
        altText: String(formData.get("altText") ?? ""),
        caption: String(formData.get("caption") ?? ""),
        isDecorative: formData.get("isDecorative") === "on",
      },
    ));
  } catch (error) {
    if (error instanceof MediaValidationError || error instanceof ZodError) {
      redirect(
        `/admin/photos?error=${encodeURIComponent(
          error instanceof MediaValidationError
            ? error.message
            : "Check the alternative text and caption",
        )}`,
      );
    }
    throw error;
  }
  revalidatePath("/admin/photos");
  revalidatePath(`/admin/places/${placeId}`);
  redirect("/admin/photos?decision=approved");
}

export async function rejectVisitPhotoAction(formData: FormData) {
  const session = await requireAdminSession();
  try {
    await rejectVisitPhoto(
      session.actor,
      String(formData.get("photoId") ?? ""),
    );
  } catch (error) {
    if (error instanceof MediaValidationError) {
      redirect(`/admin/photos?error=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }
  revalidatePath("/admin/photos");
  redirect("/admin/photos?decision=rejected");
}
