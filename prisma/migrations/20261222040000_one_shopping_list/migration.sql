-- One shopping list for the household, in place of one per week or per trip.
--
-- Any lists there are become one: their lines are moved, not copied or
-- dropped, oldest list first, and keep their checks. ShoppingListItem is
-- altered in place and never rebuilt, because dropping it with foreign keys on
-- would cascade into ShoppingItemSource.

INSERT OR IGNORE INTO "ShoppingList" ("id", "name") VALUES ('list', 'Shopping list');

CREATE TEMP TABLE "_line_order" AS
  SELECT i."id" AS "id", ROW_NUMBER() OVER (ORDER BY l."createdAt", l."id", i."sortOrder", i."id") - 1 AS "position"
  FROM "ShoppingListItem" i JOIN "ShoppingList" l ON l."id" = i."listId";
UPDATE "ShoppingListItem" SET
  "sortOrder" = (SELECT "position" FROM "_line_order" o WHERE o."id" = "ShoppingListItem"."id"),
  "listId" = 'list';
DROP TABLE "_line_order";

DELETE FROM "ShoppingList" WHERE "id" <> 'list';

-- A list no longer belongs to a week. Sale prices are read from the flyer when
-- the list is shown, and a bought line is never reopened, so nothing needs the
-- notes saved about either.
DROP INDEX "ShoppingList_weekStart_key";
ALTER TABLE "ShoppingList" DROP COLUMN "weekStart";
DROP INDEX "ShoppingListItem_flyerItemId_idx";
ALTER TABLE "ShoppingListItem" DROP COLUMN "flyerItemId";
ALTER TABLE "ShoppingListItem" DROP COLUMN "saleNote";
ALTER TABLE "ShoppingListItem" DROP COLUMN "changeNote";

-- How much of a line each recipe asked for, so one can be taken off again.
ALTER TABLE "ShoppingItemSource" ADD COLUMN "quantity" REAL;

-- When a planned recipe went on the list, so it is only put there once.
ALTER TABLE "PlanItem" ADD COLUMN "listedAt" DATETIME;
