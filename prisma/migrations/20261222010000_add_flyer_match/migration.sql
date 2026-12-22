-- Settled answers about which store products are which ingredients.
--
-- Not tied to a flyer: the store reuses its product ids, so an answer given
-- this week is still right when the product is next on sale.

-- CreateTable
CREATE TABLE "FlyerMatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "store" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "ingredientId" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "decidedBy" TEXT NOT NULL,
    CONSTRAINT "FlyerMatch_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "Ingredient" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "FlyerMatch_store_externalId_ingredientId_key" ON "FlyerMatch"("store", "externalId", "ingredientId");
