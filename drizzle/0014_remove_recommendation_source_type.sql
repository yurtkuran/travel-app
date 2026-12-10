-- Where a place was recommended is now free text in source_name; the fixed
-- list of source types is gone.
ALTER TABLE "place_submission_provenance" DROP COLUMN "source_type";--> statement-breakpoint
DROP TYPE "public"."recommendation_source_type";