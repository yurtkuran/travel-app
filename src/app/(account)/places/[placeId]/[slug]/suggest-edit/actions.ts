"use server";

import { redirect } from "next/navigation";
import { ZodError } from "zod";

import { requireCurrentSession } from "@/features/auth/server/session";
import {
  linksFromFormData,
  PlaceLinkError,
} from "@/features/places/server/links";
import type { CanonicalPlaceInput } from "@/features/places/server/management";
import {
  createChangeProposal,
  ProposalError,
} from "@/features/places/server/proposals";

export async function createProposalAction(formData: FormData) {
  const placeId = String(formData.get("placeId") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const returnTo = `/places/${placeId}/${slug}/suggest-edit`;
  const session = await requireCurrentSession(returnTo);
  let proposal: { id: string };
  try {
    proposal = await createChangeProposal(
      session.actor,
      placeId,
      {
        addressCity: String(formData.get("addressCity") ?? ""),
        addressLine2: String(formData.get("addressLine2") ?? ""),
        categoryId: String(formData.get("categoryId") ?? ""),
        cityId: String(formData.get("cityId") ?? ""),
        description: String(formData.get("description") ?? ""),
        links: linksFromFormData(formData) as CanonicalPlaceInput["links"],
        name: String(formData.get("name") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        postalCode: String(formData.get("postalCode") ?? ""),
        streetAddress: String(formData.get("streetAddress") ?? ""),
        typeLabel: String(formData.get("typeLabel") ?? ""),
      },
      String(formData.get("submitterNotes") ?? ""),
    );
  } catch (error) {
    if (
      error instanceof ProposalError ||
      error instanceof PlaceLinkError ||
      error instanceof ZodError
    ) {
      redirect(`${returnTo}?error=validation`);
    }
    throw error;
  }
  redirect(`/my/proposals/${proposal.id}?created=true`);
}
