CREATE TABLE "link_labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(40) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "link_labels_name_check" CHECK (char_length(trim("link_labels"."name")) between 1 and 40)
);
--> statement-breakpoint
DROP INDEX "place_links_identity_unique";--> statement-breakpoint
ALTER TABLE "place_links" ADD COLUMN "label_id" uuid;--> statement-breakpoint
ALTER TABLE "place_links" ADD COLUMN "title" varchar(160);--> statement-breakpoint
ALTER TABLE "link_labels" ADD CONSTRAINT "link_labels_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "link_labels_name_unique" ON "link_labels" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "place_links" ADD CONSTRAINT "place_links_label_id_link_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."link_labels"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "place_links_primary_unique" ON "place_links" USING btree ("place_id","type") WHERE "place_links"."type" in ('official_website', 'map_listing');--> statement-breakpoint
CREATE INDEX "place_links_label_idx" ON "place_links" USING btree ("label_id");--> statement-breakpoint
ALTER TABLE "place_links" ADD CONSTRAINT "place_links_labelled_check" CHECK ("place_links"."type" <> 'other' or "place_links"."label_id" is not null or char_length(trim(coalesce("place_links"."label", ''))) > 0);--> statement-breakpoint
INSERT INTO "link_labels" ("name") VALUES ('Yelp'), ('Blog Post'), ('YouTube'), ('IG Post'), ('FB Post');
