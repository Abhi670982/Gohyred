-- CreateTable: about_team_members
-- Admin-managed team members rendered on the public About page
-- ("Meet the Team — The people behind Gohyred" section).

CREATE TABLE "about_team_members" (
    "id"          TEXT NOT NULL,
    "name"        TEXT NOT NULL,
    "role"        TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "badge"       TEXT NOT NULL DEFAULT '',
    "photoUrl"    TEXT,
    "linkedinUrl" TEXT,
    "twitterUrl"  TEXT,
    "githubUrl"   TEXT,
    "email"       TEXT,
    "otherUrl"    TEXT,
    "isActive"    BOOLEAN NOT NULL DEFAULT true,
    "sortOrder"   INTEGER NOT NULL DEFAULT 0,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "about_team_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: public listing query orders by (isActive, sortOrder)
CREATE INDEX "about_team_members_isActive_sortOrder_idx"
    ON "about_team_members"("isActive", "sortOrder");
