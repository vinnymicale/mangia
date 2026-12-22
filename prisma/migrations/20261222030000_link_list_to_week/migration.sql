-- One shopping list per planned week, with the week's sales marked on it.
--
-- Columns are added in place and nothing is rebuilt. That matters here:
-- scripts/migrate.mjs runs this inside a transaction with foreign keys on, and
-- dropping the old ShoppingListItem to rebuild it would cascade into
-- ShoppingItemSource and lose which recipe each line came from. SQLite does
-- allow ADD COLUMN with a REFERENCES clause as long as the default is NULL.

-- AlterTable
ALTER TABLE "ShoppingList" ADD COLUMN "weekStart" DATETIME;

-- AlterTable
ALTER TABLE "ShoppingListItem" ADD COLUMN "flyerItemId" TEXT REFERENCES "FlyerItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShoppingListItem" ADD COLUMN "saleNote" TEXT;
ALTER TABLE "ShoppingListItem" ADD COLUMN "changeNote" TEXT;

-- CreateIndex
-- Any number of lists can have no week: SQLite treats NULLs as distinct.
CREATE UNIQUE INDEX "ShoppingList_weekStart_key" ON "ShoppingList"("weekStart");

-- CreateIndex
CREATE INDEX "ShoppingListItem_flyerItemId_idx" ON "ShoppingListItem"("flyerItemId");
