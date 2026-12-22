-- The store flyer: sale prices and the dates they hold for.
--
-- Two new tables and nothing else, so an installation that never loads a
-- flyer is unaffected.

-- CreateTable
CREATE TABLE "Flyer" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "store" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "startsOn" DATETIME NOT NULL,
    "endsOn" DATETIME NOT NULL,
    "fetchedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FlyerItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "flyerId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "department" TEXT,
    "priceText" TEXT NOT NULL,
    "savingsText" TEXT,
    "unit" TEXT,
    "salePrice" REAL,
    "regularPrice" REAL,
    "percentOff" INTEGER,
    CONSTRAINT "FlyerItem_flyerId_fkey" FOREIGN KEY ("flyerId") REFERENCES "Flyer" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Flyer_store_startsOn_endsOn_key" ON "Flyer"("store", "startsOn", "endsOn");

-- CreateIndex
CREATE UNIQUE INDEX "FlyerItem_flyerId_externalId_key" ON "FlyerItem"("flyerId", "externalId");
