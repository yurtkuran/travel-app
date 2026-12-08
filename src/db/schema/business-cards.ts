import { relations, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

import { users } from "./auth";
import { places } from "./places";

/**
 * Business cards a user keeps for a place. They are always private to their
 * owner; the display order keeps a card's front and back together.
 */
export const businessCards = pgTable(
  "business_cards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placeId: uuid("place_id")
      .notNull()
      .references(() => places.id, { onDelete: "cascade" }),
    storageKey: varchar("storage_key", { length: 512 }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    displayOrder: integer("display_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("business_cards_storage_key_unique").on(table.storageKey),
    index("business_cards_owner_place_order_idx").on(
      table.userId,
      table.placeId,
      table.displayOrder,
    ),
    check("business_cards_width_check", sql`${table.width} > 0`),
    check("business_cards_height_check", sql`${table.height} > 0`),
    check(
      "business_cards_display_order_check",
      sql`${table.displayOrder} >= 0`,
    ),
  ],
);

export const businessCardsRelations = relations(businessCards, ({ one }) => ({
  place: one(places, {
    fields: [businessCards.placeId],
    references: [places.id],
  }),
  user: one(users, { fields: [businessCards.userId], references: [users.id] }),
}));
