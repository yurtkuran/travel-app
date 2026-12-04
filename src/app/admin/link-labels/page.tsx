import { DataTable } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FeedbackBanner } from "@/components/ui/feedback-banner";
import { FormConfirmationDialog } from "@/components/ui/form-confirmation-dialog";
import { PageHeading } from "@/components/ui/page-heading";
import { StatusBadge } from "@/components/ui/status-badge";
import { requireAdminSession } from "@/features/auth/server/session";
import { maximumLinkLabelLength } from "@/features/places/links";
import {
  listManagedLinkLabels,
  type ManagedLinkLabel,
} from "@/features/places/server/links";

import { linkLabelVisibilityAction, renameLinkLabelAction } from "./actions";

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
      {query.error ? (
        <FeedbackBanner tone="error">
          The label could not be renamed. Labels must be unique and{" "}
          {maximumLinkLabelLength} characters or fewer.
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
              stay on existing links but are no longer offered.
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
                  <div className="link-label-actions">
                    <FormConfirmationDialog
                      action={renameLinkLabelAction}
                      confirmLabel="Rename label"
                      description={`Links that use ${label.name} show the new name everywhere.`}
                      eyebrow="Rename label"
                      fields={{ labelId: label.id }}
                      title={`Rename ${label.name}`}
                      triggerLabel="Rename"
                      variant="secondary"
                    >
                      <div className="form-field confirmation-dialog__field">
                        <label htmlFor={`link-label-name-${label.id}`}>
                          Label
                        </label>
                        <input
                          defaultValue={label.name}
                          id={`link-label-name-${label.id}`}
                          maxLength={maximumLinkLabelLength}
                          name="name"
                          required
                        />
                      </div>
                    </FormConfirmationDialog>
                    <form action={linkLabelVisibilityAction}>
                      <input name="labelId" type="hidden" value={label.id} />
                      <input
                        name="intent"
                        type="hidden"
                        value={label.isActive ? "hide" : "show"}
                      />
                      <button className="button-secondary" type="submit">
                        {label.isActive ? "Hide" : "Show"}
                      </button>
                    </form>
                  </div>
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
