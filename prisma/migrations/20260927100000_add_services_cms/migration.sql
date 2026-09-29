-- Add Services CMS: services_settings, services_projects, services_testimonials
-- Backs the public /services page + Admin → Services section.
--
-- Design notes:
--   * services_settings is a single-row config record (servicesId = "global",
--     mirrors the "settings" table pattern). It holds ONLY admin-controlled
--     numbers. The "Team Members" stat is deliberately NOT stored here — the
--     existing about_team_members table remains the single source of truth
--     and the stat is derived from it (no duplicate counting source).
--   * services_projects / services_testimonials: bounded public reads are
--     always (isPublished, sortOrder) ordered with a fixed take, so one
--     composite index each covers the exact public query shape. No other
--     indexes are added — admin list queries are small and rare.
--   * No relations to User/AboutTeamMember — CMS content is standalone and
--     team data is REUSED from AboutTeamMember, never duplicated.

CREATE TABLE "services_settings" (
    "id"                TEXT NOT NULL,
    "servicesId"        TEXT NOT NULL DEFAULT 'global',
    "projectsDelivered" INTEGER NOT NULL DEFAULT 0,
    "clientFeedback"    INTEGER NOT NULL DEFAULT 0,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "services_settings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "services_settings_servicesId_key"
    ON "services_settings"("servicesId");

CREATE TABLE "services_projects" (
    "id"           TEXT NOT NULL,
    "title"        TEXT NOT NULL,
    "description"  TEXT NOT NULL DEFAULT '',
    "imageUrl"     TEXT,
    "projectUrl"   TEXT,
    "technologies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "sortOrder"    INTEGER NOT NULL DEFAULT 0,
    "isPublished"  BOOLEAN NOT NULL DEFAULT true,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "services_projects_pkey" PRIMARY KEY ("id")
);

-- Public query: WHERE isPublished ORDER BY sortOrder ASC LIMIT n
CREATE INDEX "services_projects_isPublished_sortOrder_idx"
    ON "services_projects"("isPublished", "sortOrder");

CREATE TABLE "services_testimonials" (
    "id"          TEXT NOT NULL,
    "quote"       TEXT NOT NULL,
    "clientName"  TEXT NOT NULL,
    "clientRole"  TEXT NOT NULL DEFAULT '',
    "company"     TEXT NOT NULL DEFAULT '',
    "avatarUrl"   TEXT,
    "sortOrder"   INTEGER NOT NULL DEFAULT 0,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "services_testimonials_pkey" PRIMARY KEY ("id")
);

-- Public query: WHERE isPublished ORDER BY sortOrder ASC LIMIT n
CREATE INDEX "services_testimonials_isPublished_sortOrder_idx"
    ON "services_testimonials"("isPublished", "sortOrder");
