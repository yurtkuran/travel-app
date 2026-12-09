import Link from "next/link";

import { DataTable } from "@/components/ui/data-table";
import { PageHeading } from "@/components/ui/page-heading";
import {
  getOwnActivitySummary,
  type RecentVisit,
} from "@/features/activity/server/summary";
import { requireCurrentSession } from "@/features/auth/server/session";

export default async function MyDashboardPage() {
  const session = await requireCurrentSession("/my");
  const { counts, recentVisits } = await getOwnActivitySummary(session.actor);
  const hasActivity = Boolean(
    counts.visits || counts.reviews || counts.submissions,
  );

  return (
    <>
      <PageHeading
        description="Your private visits, public reviews, and place contributions live together here. Administrators still see only their own personal history."
        eyebrow="My activity"
        title={`Welcome, ${session.name}`}
      />
      <section aria-label="Activity summary" className="metric-grid">
        <Link className="metric-card" href="/my/visits">
          <p className="eyebrow">Private</p>
          <p className="metric-card__value">{counts.visits}</p>
          <p className="metric-card__label">Visits recorded</p>
        </Link>
        <Link className="metric-card" href="/my/reviews">
          <p className="eyebrow">Public</p>
          <p className="metric-card__value">{counts.reviews}</p>
          <p className="metric-card__label">Reviews shared</p>
        </Link>
        <Link className="metric-card" href="/my/submissions">
          <p className="eyebrow">Contributions</p>
          <p className="metric-card__value">{counts.submissions}</p>
          <p className="metric-card__label">Places submitted</p>
        </Link>
      </section>
      {recentVisits.length ? (
        <section className="dashboard-section">
          <div className="dashboard-section__heading">
            <div>
              <p className="eyebrow">Private</p>
              <h2>Recent visits</h2>
            </div>
            <Link className="button-secondary" href="/my/visits">
              All visits
            </Link>
          </div>
          <DataTable<RecentVisit>
            caption="Your most recent visits"
            columns={[
              {
                header: "Place",
                key: "place",
                render: (visit) => (
                  <Link href={`/places/${visit.placeId}/${visit.placeSlug}`}>
                    <strong>{visit.placeName}</strong>
                  </Link>
                ),
              },
              {
                header: "Visited",
                key: "date",
                render: (visit) => visit.visitedOn,
              },
              {
                header: "Rating",
                key: "rating",
                render: (visit) => `${visit.overallRating} / 5`,
              },
              {
                align: "end",
                header: "Action",
                key: "action",
                render: (visit) => (
                  <Link
                    className="button-secondary"
                    href={`/places/${visit.placeId}/${visit.placeSlug}/visits`}
                  >
                    View history
                  </Link>
                ),
              },
            ]}
            getRowKey={(visit) => visit.id}
            rows={recentVisits}
          />
        </section>
      ) : null}
      {hasActivity ? null : (
        <section className="empty-state">
          <div>
            <p className="eyebrow">Your archive begins here</p>
            <h2>No activity yet</h2>
            <p>
              Visit history, reviews, and submissions will appear as you add
              them.
            </p>
          </div>
        </section>
      )}
    </>
  );
}
