-- A placeholder for imported places whose category is not known yet. It is
-- inactive, so it never appears publicly or in category pickers, and a place
-- in it cannot be published until an admin chooses a real category.
INSERT INTO "categories" ("id", "name", "slug", "description", "display_order", "is_active") VALUES
  ('00000000-0000-4000-8000-000000000299', 'Needs category', 'needs-category', 'Placeholder for imported places; choose a real category before publishing.', 999, false)
ON CONFLICT DO NOTHING;
