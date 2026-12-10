"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireCurrentSession } from "@/features/auth/server/session";
import { saveProvenanceFromForm } from "@/features/places/server/provenance-action";
import type { SubmissionActionState } from "@/features/places/submission-action-state";

export async function updateOwnProvenanceAction(
  previous: SubmissionActionState,
  formData: FormData,
): Promise<SubmissionActionState> {
  const placeId = String(formData.get("placeId") ?? "");
  const session = await requireCurrentSession(
    `/my/submissions/${encodeURIComponent(placeId)}`,
  );
  const failure = await saveProvenanceFromForm(
    session.actor,
    placeId,
    previous,
    formData,
  );
  if (failure) return failure;
  revalidatePath(`/admin/places/${placeId}`);
  redirect(`/my/submissions/${placeId}?updated=source`);
}
