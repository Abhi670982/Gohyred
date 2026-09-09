-- GIN Trigram Index on Country (completes the OR-tree for location/city/country multi-filter queries)
CREATE INDEX IF NOT EXISTS "jobs_country_trgm_idx" ON "jobs" USING gin ("country" gin_trgm_ops)
WHERE "isActive" = true AND "country" IS NOT NULL;
