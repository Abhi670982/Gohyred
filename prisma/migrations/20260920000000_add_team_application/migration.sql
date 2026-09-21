-- CreateTable: team_applications
-- Public careers applications from /join-the-team, managed by admins at
-- /admin/team-applications.

CREATE TYPE "TeamApplicationStatus" AS ENUM ('NEW', 'REVIEWING', 'SHORTLISTED', 'REJECTED', 'HIRED');

CREATE TABLE "team_applications" (
    "id"             TEXT NOT NULL,
    "fullName"       TEXT NOT NULL,
    "email"          TEXT NOT NULL,
    "phone"          TEXT NOT NULL,
    "role"           TEXT NOT NULL,
    "college"        TEXT NOT NULL,
    "course"         TEXT NOT NULL,
    "graduationYear" INTEGER NOT NULL,
    "location"       TEXT,
    "linkedinUrl"    TEXT,
    "githubUrl"      TEXT,
    "portfolioUrl"   TEXT,
    "experience"     TEXT,
    "introduction"   TEXT,
    "resumeUrl"      TEXT,
    "resumePublicId" TEXT,
    "resumeFileName" TEXT,
    "status"         "TeamApplicationStatus" NOT NULL DEFAULT 'NEW',
    "adminNotes"     TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_applications_pkey" PRIMARY KEY ("id")
);

-- Admin queue: default sort is (status, createdAt DESC)
CREATE INDEX "team_applications_status_createdAt_idx"
    ON "team_applications"("status", "createdAt" DESC);

-- Duplicate-submission gate: recent applications per email
CREATE INDEX "team_applications_email_createdAt_idx"
    ON "team_applications"("email", "createdAt" DESC);

-- Role filter on the admin queue
CREATE INDEX "team_applications_role_status_idx"
    ON "team_applications"("role", "status");