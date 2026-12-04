export function PageHeading({
  action,
  description,
  divider = true,
  eyebrow,
  status,
  title,
}: {
  action?: React.ReactNode;
  description?: string;
  /** Draw the rule beneath the heading. */
  divider?: boolean;
  eyebrow?: string;
  /** Shown beside the title, e.g. a publication status badge. */
  status?: React.ReactNode;
  title: string;
}) {
  return (
    <header
      className={["page-heading", divider ? null : "page-heading--no-divider"]
        .filter(Boolean)
        .join(" ")}
    >
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        {status ? (
          <div className="page-heading__title-row">
            <h1>{title}</h1>
            {status}
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        {description ? (
          <p className="page-heading__description">{description}</p>
        ) : null}
      </div>
      {action ? <div>{action}</div> : null}
    </header>
  );
}
