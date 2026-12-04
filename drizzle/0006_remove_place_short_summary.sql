-- Fold each short summary into the description before the column is removed.
-- A summary that is distinct from the description is placed first, separated
-- by a blank line. updated_at is left unchanged so pending proposals are not
-- marked stale by the migration itself.
UPDATE "places"
   SET "description" = CASE
         WHEN "description" IS NULL OR btrim("description") = '' THEN btrim("short_summary")
         WHEN btrim("short_summary") = btrim("description") THEN "description"
         ELSE btrim("short_summary") || E'\n\n' || "description"
       END
 WHERE "short_summary" IS NOT NULL AND btrim("short_summary") <> '';
--> statement-breakpoint
-- Apply the same rule to proposal snapshots so approving an existing proposal
-- cannot discard a merged summary, and so proposal history stays readable.
UPDATE "place_change_proposals"
   SET "proposed_values" = jsonb_set(
         "proposed_values" - 'shortSummary',
         '{description}',
         to_jsonb(CASE
           WHEN "proposed_values"->>'description' IS NULL
             OR btrim("proposed_values"->>'description') = ''
             THEN btrim("proposed_values"->>'shortSummary')
           WHEN btrim("proposed_values"->>'shortSummary') = btrim("proposed_values"->>'description')
             THEN "proposed_values"->>'description'
           ELSE btrim("proposed_values"->>'shortSummary') || E'\n\n' || ("proposed_values"->>'description')
         END)
       )
 WHERE nullif(btrim("proposed_values"->>'shortSummary'), '') IS NOT NULL;
--> statement-breakpoint
UPDATE "place_change_proposals"
   SET "proposed_values" = "proposed_values" - 'shortSummary'
 WHERE "proposed_values" ? 'shortSummary';
--> statement-breakpoint
-- places_description_length_check already rejects merged place descriptions
-- over 5,000 characters; enforce the same limit for proposal snapshots so the
-- migration fails visibly instead of storing text that cannot be approved.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM "place_change_proposals"
     WHERE char_length("proposed_values"->>'description') > 5000
  ) THEN
    RAISE EXCEPTION 'A merged proposal description exceeds 5,000 characters; shorten it before migrating';
  END IF;
END
$$;
--> statement-breakpoint
ALTER TABLE "places" DROP COLUMN "short_summary";
--> statement-breakpoint
CREATE INDEX "places_public_text_search_idx" ON "places" USING gin ((coalesce("name", '') || ' ' || coalesce("description", '') || ' ' || coalesce("type_label", '')) gin_trgm_ops) WHERE "status" = 'published';
