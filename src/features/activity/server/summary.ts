import "server-only";

import { getSqlClient } from "@/db/client";
import { requireCapability, type Actor } from "@/features/auth/permissions";

export interface RecentVisit {
  id: string;
  overallRating: number;
  placeId: string;
  placeName: string;
  placeSlug: string;
  visitedOn: string;
}

/** The person's own counts and latest visits for the My activity overview. */
export async function getOwnActivitySummary(actor: Actor, recent = 5) {
  requireCapability(actor, "visits.manageOwn");
  const sql = getSqlClient();
  const [[counts], recentVisits] = await Promise.all([
    sql<{ reviews: number; submissions: number; visits: number }[]>`
      select (select count(*)::integer from visits where user_id = ${actor.id}) as visits,
             (select count(*)::integer from reviews where user_id = ${actor.id}) as reviews,
             (select count(*)::integer from places where submitted_by_user_id = ${actor.id}) as submissions
    `,
    sql<RecentVisit[]>`
      select visit.id,
             visit.place_id as "placeId",
             visit.visited_on::text as "visitedOn",
             visit.overall_rating as "overallRating",
             place.name as "placeName",
             place.slug as "placeSlug"
        from visits visit
        join places place on place.id = visit.place_id
       where visit.user_id = ${actor.id}
       order by visit.visited_on desc, visit.created_at desc
       limit ${recent}
    `,
  ]);
  return { counts: counts!, recentVisits };
}
