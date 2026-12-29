-- Days filled in by the week generator, and what it may do with each quick add.
ALTER TABLE "QuickAdd" ADD COLUMN "staple" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "QuickAdd" ADD COLUMN "autoMeals" TEXT NOT NULL DEFAULT 'lunch,dinner';

ALTER TABLE "PlanSlot" ADD COLUMN "auto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PlanSlot" ADD COLUMN "listedAt" DATETIME;
