"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ZodError } from "zod";

import { requireAdminSession } from "@/features/auth/server/session";
import {
  deleteLinkLabel,
  PlaceLinkError,
  renameLinkLabel,
  setLinkLabelActive,
} from "@/features/places/server/links";

export async function renameLinkLabelAction(formData: FormData) {
  const session = await requireAdminSession();
  try {
    await renameLinkLabel(
      session.actor,
      String(formData.get("labelId") ?? ""),
      String(formData.get("name") ?? ""),
    );
  } catch (error) {
    if (error instanceof PlaceLinkError || error instanceof ZodError) {
      redirect("/admin/link-labels?error=rename");
    }
    throw error;
  }
  revalidatePath("/admin/link-labels");
  redirect("/admin/link-labels?updated=renamed");
}

export async function linkLabelVisibilityAction(formData: FormData) {
  const session = await requireAdminSession();
  const show = formData.get("intent") === "show";
  await setLinkLabelActive(
    session.actor,
    String(formData.get("labelId") ?? ""),
    show,
  );
  revalidatePath("/admin/link-labels");
  redirect(`/admin/link-labels?updated=${show ? "shown" : "hidden"}`);
}

export async function deleteLinkLabelAction(formData: FormData) {
  const session = await requireAdminSession();
  try {
    await deleteLinkLabel(session.actor, String(formData.get("labelId") ?? ""));
  } catch (error) {
    if (error instanceof PlaceLinkError) {
      redirect("/admin/link-labels?error=delete");
    }
    throw error;
  }
  revalidatePath("/admin/link-labels");
  redirect("/admin/link-labels?updated=deleted");
}
