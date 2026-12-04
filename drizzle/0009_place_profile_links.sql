ALTER TYPE "public"."place_link_type" ADD VALUE 'yelp';--> statement-breakpoint
ALTER TYPE "public"."place_link_type" ADD VALUE 'facebook';--> statement-breakpoint
ALTER TYPE "public"."place_link_type" ADD VALUE 'youtube';--> statement-breakpoint
ALTER TYPE "public"."place_link_type" ADD VALUE 'linkedin';--> statement-breakpoint
DROP INDEX "place_links_primary_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "place_links_primary_unique" ON "place_links" USING btree ("place_id","type") WHERE "place_links"."type" <> 'other';