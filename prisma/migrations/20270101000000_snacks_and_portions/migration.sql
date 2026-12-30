-- How much each person has of a planned meal, snacks on the list, what to buy
-- for a quick add, and a color of each person's own.
ALTER TABLE "PlanSlot" ADD COLUMN "servings" REAL NOT NULL DEFAULT 1;
ALTER TABLE "ShoppingListItem" ADD COLUMN "snack" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "QuickAdd" ADD COLUMN "buy" TEXT;
ALTER TABLE "HouseholdMember" ADD COLUMN "color" TEXT;
-- Servings made on top of the usual, for bigger portions.
ALTER TABLE "PlanItem" ADD COLUMN "extra" INTEGER NOT NULL DEFAULT 0;
-- Decided before the week was generated: the generator leaves it as it is.
ALTER TABLE "PlanItem" ADD COLUMN "settled" BOOLEAN NOT NULL DEFAULT false;
-- The meals to cook for are ticked when generating, so nothing counts recipes.
DROP TABLE "WeekTarget";
DELETE FROM "Setting" WHERE "key" = 'plan.recipesPerWeek';
