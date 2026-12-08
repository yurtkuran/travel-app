CREATE TYPE "public"."visit_photo_share_status" AS ENUM('private', 'pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TABLE "visit_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"place_id" uuid NOT NULL,
	"storage_key" varchar(512) NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"share_status" "visit_photo_share_status" DEFAULT 'private' NOT NULL,
	"place_media_id" uuid,
	"reviewed_by_user_id" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visit_photos_width_check" CHECK ("visit_photos"."width" > 0),
	CONSTRAINT "visit_photos_height_check" CHECK ("visit_photos"."height" > 0),
	CONSTRAINT "visit_photos_display_order_check" CHECK ("visit_photos"."display_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "visit_photos" ADD CONSTRAINT "visit_photos_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_photos" ADD CONSTRAINT "visit_photos_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_photos" ADD CONSTRAINT "visit_photos_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_photos" ADD CONSTRAINT "visit_photos_place_media_id_media_id_fk" FOREIGN KEY ("place_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_photos" ADD CONSTRAINT "visit_photos_reviewed_by_user_id_user_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "visit_photos_storage_key_unique" ON "visit_photos" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "visit_photos_visit_order_idx" ON "visit_photos" USING btree ("visit_id","display_order");--> statement-breakpoint
CREATE INDEX "visit_photos_owner_place_idx" ON "visit_photos" USING btree ("user_id","place_id");--> statement-breakpoint
CREATE INDEX "visit_photos_pending_idx" ON "visit_photos" USING btree ("created_at") WHERE "visit_photos"."share_status" = 'pending';