-- Republishing a place used to leave images added while it was unpublished
-- as drafts, so they never showed. Publish those images now; images that
-- belong to a pending change proposal stay as they are.
UPDATE "media"
   SET "status" = 'published', "updated_at" = now()
  FROM "places"
 WHERE "places"."id" = "media"."place_id"
   AND "places"."status" = 'published'
   AND "media"."status" = 'draft'
   AND "media"."proposal_id" IS NULL;
