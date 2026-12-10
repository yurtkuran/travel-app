import "server-only";

import { z } from "zod";

import type { Actor } from "@/features/auth/permissions";
import type { SubmissionActionState } from "@/features/places/submission-action-state";

import {
  placeProvenanceSchema,
  PlaceSubmissionError,
  updatePlaceProvenance,
} from "./submissions";

/**
 * Saves the "How you found it" form for a server action. Returns the error
 * state to show, or null once saved so the action can redirect.
 */
export async function saveProvenanceFromForm(
  actor: Actor,
  placeId: string,
  previous: SubmissionActionState,
  formData: FormData,
): Promise<SubmissionActionState | null> {
  const failure = (
    message: string,
    fieldErrors: SubmissionActionState["fieldErrors"] = {},
  ): SubmissionActionState => ({
    fieldErrors,
    message,
    revision: previous.revision + 1,
    status: "error",
  });
  if (!z.uuid().safeParse(placeId).success)
    return failure("The place could not be found.");
  const parsed = placeProvenanceSchema.safeParse({
    recommendedOn: String(formData.get("recommendedOn") ?? ""),
    sourceName: String(formData.get("sourceName") ?? ""),
    sourceUrl: String(formData.get("sourceUrl") ?? ""),
    submissionNotes: String(formData.get("submissionNotes") ?? ""),
  });
  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return failure(
      "Review the highlighted fields and try again.",
      Object.fromEntries(
        Object.entries(fieldErrors).map(([field, messages]) => [
          field,
          Array.isArray(messages) ? messages[0] : undefined,
        ]),
      ),
    );
  }
  try {
    await updatePlaceProvenance(actor, placeId, parsed.data);
  } catch (error) {
    if (error instanceof PlaceSubmissionError) return failure(error.message);
    throw error;
  }
  return null;
}
