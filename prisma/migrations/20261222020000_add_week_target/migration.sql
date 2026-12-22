-- How many recipes the cook wants in a given week, when it differs from the
-- saved default.

-- CreateTable
CREATE TABLE "WeekTarget" (
    "weekStart" DATETIME NOT NULL PRIMARY KEY,
    "recipes" INTEGER NOT NULL
);
