-- Add GOOGLE_PLACES to the LocationSource enum.
-- PostgreSQL requires ALTER TYPE to add enum values; this is safe and non-destructive.
-- Existing rows are unaffected: their source values remain as-is.

ALTER TYPE "LocationSource" ADD VALUE IF NOT EXISTS 'GOOGLE_PLACES';
