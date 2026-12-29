-- Things eaten often that need no recipe, and what the cook said about a week.

-- CreateTable
CREATE TABLE "QuickAdd" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kcal" REAL,
    "protein" REAL,
    "carbs" REAL,
    "fat" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" DATETIME
);

-- CreateTable
CREATE TABLE "PlanWeekInfo" (
    "weekStart" DATETIME NOT NULL PRIMARY KEY,
    "favorite" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT
);

-- Added in place: SQLite allows a REFERENCES column when its default is NULL.
-- Rebuilding PlanItem inside the migration's transaction would cascade into
-- PlanSlot and empty the calendar.
ALTER TABLE "PlanItem" ADD COLUMN "quickAddId" TEXT REFERENCES "QuickAdd" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "PlanItem_weekStart_quickAddId_key" ON "PlanItem"("weekStart", "quickAddId");
