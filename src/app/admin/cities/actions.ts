"use server";

import { revalidatePath } from "next/cache";

import type { TaxonomyActionState } from "@/features/taxonomy/action-state";
import {
  mutationErrorActionState,
  successActionState,
  validationActionState,
} from "@/features/taxonomy/server/action-helpers";
import {
  createCity,
  createCitySchema,
  updateCity,
} from "@/features/taxonomy/server/taxonomy";
import { requireAdminSession } from "@/features/auth/server/session";

export async function createCityAction(
  previous: TaxonomyActionState,
  formData: FormData,
): Promise<TaxonomyActionState> {
  const session = await requireAdminSession();
  const parsed = createCitySchema.safeParse({
    countryCode: String(formData.get("countryCode") ?? ""),
    name: String(formData.get("name") ?? ""),
    region: String(formData.get("region") ?? ""),
  });
  if (!parsed.success) return validationActionState(previous, parsed.error);

  try {
    await createCity(session.actor, parsed.data);
    revalidatePath("/admin/cities");
    return successActionState(previous, `${parsed.data.name} was created.`);
  } catch (error) {
    return mutationErrorActionState(previous, error);
  }
}

export async function updateCityAction(
  previous: TaxonomyActionState,
  formData: FormData,
): Promise<TaxonomyActionState> {
  const session = await requireAdminSession();
  const cityId = String(formData.get("cityId") ?? "");
  const parsed = createCitySchema.safeParse({
    countryCode: String(formData.get("countryCode") ?? ""),
    name: String(formData.get("name") ?? ""),
    region: String(formData.get("region") ?? ""),
  });
  if (!parsed.success) return validationActionState(previous, parsed.error);

  try {
    await updateCity(session.actor, cityId, parsed.data);
    // Places show the city's name, so every page may need refreshing.
    revalidatePath("/", "layout");
    return successActionState(previous, `${parsed.data.name} was saved.`);
  } catch (error) {
    return mutationErrorActionState(previous, error);
  }
}
