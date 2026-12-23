-- Recipes the cook marked to find again.
ALTER TABLE "Recipe" ADD COLUMN "favorite" BOOLEAN NOT NULL DEFAULT false;

-- Half a recipe, or one and a half: the count becomes a fraction. The column is
-- swapped in place rather than the table rebuilt, so nothing cascades.
ALTER TABLE "ShoppingItemSource" ADD COLUMN "times_real" REAL NOT NULL DEFAULT 1;
UPDATE "ShoppingItemSource" SET "times_real" = "times";
ALTER TABLE "ShoppingItemSource" DROP COLUMN "times";
ALTER TABLE "ShoppingItemSource" RENAME COLUMN "times_real" TO "times";
