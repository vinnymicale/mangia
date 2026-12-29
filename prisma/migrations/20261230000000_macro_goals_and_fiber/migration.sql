-- Daily macro goals per person, and fiber on quick adds. All optional.
ALTER TABLE "HouseholdMember" ADD COLUMN "goalKcal" REAL;
ALTER TABLE "HouseholdMember" ADD COLUMN "goalProtein" REAL;
ALTER TABLE "HouseholdMember" ADD COLUMN "goalCarbs" REAL;
ALTER TABLE "HouseholdMember" ADD COLUMN "goalFat" REAL;
ALTER TABLE "HouseholdMember" ADD COLUMN "goalFiber" REAL;

ALTER TABLE "QuickAdd" ADD COLUMN "fiber" REAL;
