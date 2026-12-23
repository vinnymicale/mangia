-- How many times over a recipe is on a line, so it can be cooked twice in a week.
ALTER TABLE "ShoppingItemSource" ADD COLUMN "times" INTEGER NOT NULL DEFAULT 1;

-- Where a line was dragged to in the aisle view, apart from its place as added.
ALTER TABLE "ShoppingListItem" ADD COLUMN "aisleOrder" INTEGER;

-- Which section something was moved to by hand, remembered for next time.
CREATE TABLE "AislePlacement" (
    "name" TEXT NOT NULL PRIMARY KEY,
    "aisle" TEXT NOT NULL
);
