/**
 * The inactive category for imported places whose category is not known
 * yet (migration 0012). Places in it cannot be published until an admin
 * chooses a real category.
 */
export const placeholderCategory = {
  id: "00000000-0000-4000-8000-000000000299",
  name: "Needs category",
} as const;
