import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { PageHeading } from "@/components/ui/page-heading";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireAdminSession } from "@/features/auth/server/session";
import { maximumLinkLabelLength } from "@/features/places/links";
import {
  listManagedLinkLabels,
  type ManagedLinkLabel,
} from "@/features/places/server/links";

import { LinkLabelMenu } from "./link-label-menu";

export default async function AdminLinkLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; updated?: string }>;
}) {
  const session = await requireAdminSession();
  const [labels, query] = await Promise.all([
    listManagedLinkLabels(session.actor),
    searchParams,
  ]);

  return (
    <>
      <PageHeading title="Manage link labels" />
      {query.updated ? (
        <FeedbackBanner>Label {query.updated}.</FeedbackBanner>
      ) : null}
      {query.error === "rename" ? (
        <FeedbackBanner tone="error">
          The label could not be renamed. Labels must be unique and{" "}
          {maximumLinkLabelLength} characters or fewer.
        </FeedbackBanner>
      ) : null}
      {query.error === "delete" ? (
        <FeedbackBanner tone="error">
          The label could not be deleted because a link now uses it. Hide it
          instead.
        </FeedbackBanner>
      ) : null}
      <section
        aria-labelledby="link-label-list-title"
        className="management-list"
      >
        <div className="management-list__heading">
          <div>
            <h2 id="link-label-list-title">Link labels</h2>
            <p className="media-manager__note">
              Labels offered when adding links to a place. Administrators add
              labels with Custom on the place form; contributors&apos; labels
              are added when their submission or edit is approved. Hidden labels
              stay on existing links but are no longer offered. Labels no link
              uses can be deleted.
            </p>
          </div>
        </div>
        {labels.length ? (
          <DataTable<ManagedLinkLabel>
            caption="Link labels"
            columns={[
              {
                header: "Label",
                key: "name",
                render: (label) => <strong>{label.name}</strong>,
              },
              {
                align: "end",
                header: "Links",
                key: "links",
                render: (label) => label.linkCount,
              },
              {
                align: "end",
                header: "Status",
                key: "status",
                render: (label) => (
                  <StatusBadge tone={label.isActive ? "positive" : "neutral"}>
                    {label.isActive ? "Offered" : "Hidden"}
                  </StatusBadge>
                ),
              },
              {
                align: "end",
                header: "Actions",
                key: "actions",
                render: (label) => (
                  <LinkLabelMenu
                    canDelete={
                      label.linkCount === 0 && label.pendingProposalCount === 0
                    }
                    id={label.id}
                    isActive={label.isActive}
                    name={label.name}
                  />
                ),
              },
            ]}
            getRowKey={(label) => label.id}
            rows={labels}
          />
        ) : (
          <EmptyState
            description="Labels appear here once an administrator adds one with Custom on a place form."
            eyebrow="No labels"
            title="No link labels yet"
          />
        )}
      </section>
    </>
  );
}
