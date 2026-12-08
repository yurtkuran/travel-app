CREATE TABLE "business_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"place_id" uuid NOT NULL,
	"storage_key" varchar(512) NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_cards_width_check" CHECK ("business_cards"."width" > 0),
	CONSTRAINT "business_cards_height_check" CHECK ("business_cards"."height" > 0),
	CONSTRAINT "business_cards_display_order_check" CHECK ("business_cards"."display_order" >= 0)
);
--> statement-breakpoint
ALTER TABLE "business_cards" ADD CONSTRAINT "business_cards_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_cards" ADD CONSTRAINT "business_cards_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_cards_storage_key_unique" ON "business_cards" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "business_cards_owner_place_order_idx" ON "business_cards" USING btree ("user_id","place_id","display_order");