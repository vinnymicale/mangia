-- Which branch a flyer is for. Empty for a store whose flyer names none, which
-- is every flyer loaded before this.
ALTER TABLE "Flyer" ADD COLUMN "location" TEXT NOT NULL DEFAULT '';

-- What a price depends on, such as a digital coupon.
ALTER TABLE "FlyerItem" ADD COLUMN "terms" TEXT;

-- Two branches can have different prices for the same dates.
DROP INDEX "Flyer_store_startsOn_endsOn_key";
CREATE UNIQUE INDEX "Flyer_store_location_startsOn_endsOn_key" ON "Flyer"("store", "location", "startsOn", "endsOn");
