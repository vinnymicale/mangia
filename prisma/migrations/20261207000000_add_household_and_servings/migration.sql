-- Household lanes and servings.
--
-- Two additions that only make sense together: a list of the people the cook
-- plans for (one lane per person per meal), and a count of servings on each
-- pooled item so the list can grey out what has been fully placed.
--
-- Both are additive and nullable, so an installation that never opens the new
-- Settings panel keeps behaving exactly as it did: no members means one lane
-- with memberId NULL, which is the original single-lane board.

-- CreateTable
CREATE TABLE "HouseholdMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- AlterTable: PlanItem.servings
-- SQLite can add a nullable column in place, so the table is not rebuilt and
-- existing rows keep their ids (PlanSlot points at them).
ALTER TABLE "PlanItem" ADD COLUMN "servings" INTEGER;

-- Backfill: an item added from Mangia's own library knows its recipe, so its
-- servings come from the recipe. Everything else stays NULL (not tracked),
-- which is the "never greys out" state rather than a guess.
UPDATE "PlanItem"
SET "servings" = (
    SELECT "Recipe"."servings" FROM "Recipe" WHERE "Recipe"."id" = "PlanItem"."recipeId"
)
WHERE "recipeId" IS NOT NULL;

-- AlterTable: PlanSlot.memberId
-- Rebuilt rather than ALTERed: the new column carries a foreign key, and
-- SQLite cannot add a column with a REFERENCES clause in place.
--
-- No `PRAGMA foreign_keys=OFF` around it: scripts/migrate.mjs runs each
-- migration inside a transaction, where that pragma is a no-op. It is not
-- needed -- the rows are copied into the new table explicitly, and the only
-- FK they carry (itemId) still points at rows that are not being touched.
CREATE TABLE "new_PlanSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" DATETIME NOT NULL,
    "meal" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "memberId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PlanSlot_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PlanItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PlanSlot_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "HouseholdMember" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Existing slots keep memberId NULL: they were planned before anyone was
-- added, so they belong to nobody and show in the Unassigned lane.
INSERT INTO "new_PlanSlot" ("id", "date", "meal", "itemId", "sortOrder")
SELECT "id", "date", "meal", "itemId", "sortOrder" FROM "PlanSlot";

DROP TABLE "PlanSlot";
ALTER TABLE "new_PlanSlot" RENAME TO "PlanSlot";

CREATE INDEX "PlanSlot_date_idx" ON "PlanSlot"("date");
CREATE INDEX "PlanSlot_itemId_idx" ON "PlanSlot"("itemId");
CREATE INDEX "PlanSlot_memberId_idx" ON "PlanSlot"("memberId");
