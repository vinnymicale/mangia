-- The week's plan: a pool of items per week, each assignable to a day's meal.
--
-- PlanItem.name is set even when recipeId is, so the plan stays readable after
-- the recipe it pointed at is deleted (the FK is SET NULL, not CASCADE), and
-- because imported names have no recipe behind them at all.

-- CreateTable
CREATE TABLE "PlanItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "weekStart" DATETIME NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "recipeId" TEXT,
    "quantity" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlanItem_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PlanSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" DATETIME NOT NULL,
    "meal" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PlanSlot_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PlanItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PlanItem_weekStart_idx" ON "PlanItem"("weekStart");

-- CreateIndex
CREATE INDEX "PlanSlot_date_idx" ON "PlanSlot"("date");

-- CreateIndex
CREATE INDEX "PlanSlot_itemId_idx" ON "PlanSlot"("itemId");

