import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeading } from "@/components/ui/page-heading";
import { requireAdminSession } from "@/features/auth/server/session";
import { countries } from "@/features/taxonomy/countries";
import { getCity } from "@/features/taxonomy/server/taxonomy";

import { CityForm } from "../city-form";

export default async function AdminCityPage({
  params,
}: {
  params: Promise<{ cityId: string }>;
}) {
  const session = await requireAdminSession();
  const { cityId } = await params;
  const city = await getCity(session.actor, cityId);
  if (!city) notFound();

  return (
    <>
      <PageHeading
        action={
          <Link className="button-secondary" href="/admin/cities">
            Back to cities
          </Link>
        }
        description="Correct the city's name, state or region, or country. Places in the city show the change at once, and its public page moves to an address based on the new name."
        title={city.name}
      />
      <CityForm city={city} countries={countries} />
    </>
  );
}
