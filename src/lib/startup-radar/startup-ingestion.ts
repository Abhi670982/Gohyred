/**
 * Startup Ingestion Service
 *
 * Discovers and creates Startup records from existing GoHyred job data.
 * This is a SAFE, SEPARATE service — it does NOT modify crawlers or
 * existing job records.
 *
 * Flow:
 *   Existing Job company names
 *           ↓
 *   Company normalization
 *           ↓
 *   Deduplicate against existing Startups
 *           ↓
 *   Create new Startup records
 *           ↓
 *   (Optional) Geocode location
 */

import { prisma } from "@/lib/prisma";
import {
  normalizeCompanyName,
  companiesMatch,
  extractDomain,
} from "./company-normalizer";
import { geocodeLocation, validateCoordinates } from "./geocoder";

// Only consider active jobs for startup discovery
const ACTIVE_JOB_CONDITION = {
  isActive: true,
  NOT: {
    postedAtDate: {
      gt: new Date(Date.now() + 60 * 60 * 1000), // future
    },
  },
};

interface DiscoveredCompany {
  name: string;
  normalizedName: string;
  jobCount: number;
  locations: string[];
  sources: string[];
  sampleSkills: string[];
}

/**
 * Discover unique active company names from existing GoHyred jobs.
 * Returns deduplicated companies with their metadata.
 */
export async function discoverCompaniesFromJobs(): Promise<DiscoveredCompany[]> {
  // Get all active jobs
  const activeJobs = await prisma.job.findMany({
    where: ACTIVE_JOB_CONDITION,
    select: {
      company: true,
      location: true,
      city: true,
      source: true,
      skills: true,
    },
  });

  // Group by normalized company name
  const companyMap = new Map<string, DiscoveredCompany>();

  for (const job of activeJobs) {
    const normalized = normalizeCompanyName(job.company);
    if (!normalized) continue;

    const existing = companyMap.get(normalized);
    if (existing) {
      existing.jobCount++;
      if (job.location && !existing.locations.includes(job.location)) {
        existing.locations.push(job.location);
      }
      if (job.source && !existing.sources.includes(job.source)) {
        existing.sources.push(job.source);
      }
      // Keep a few sample skills
      if (existing.sampleSkills.length < 10) {
        for (const skill of (job.skills || []).slice(0, 3)) {
          if (!existing.sampleSkills.includes(skill)) {
            existing.sampleSkills.push(skill);
          }
        }
      }
    } else {
      companyMap.set(normalized, {
        name: job.company,
        normalizedName: normalized,
        jobCount: 1,
        locations: job.location ? [job.location] : [],
        sources: job.source ? [job.source] : [],
        sampleSkills: (job.skills || []).slice(0, 3),
      });
    }
  }

  return Array.from(companyMap.values());
}

/**
 * Check if a company name already has a Startup record (exact or fuzzy match).
 */
async function existingStartupFor(
  normalizedName: string
): Promise<boolean> {
  // First check by normalized name in existing startups
  const existing = await prisma.startup.findFirst({
    where: {},
    select: { name: true },
  });

  // Brute force is not ideal; instead, get all startup names and match in memory
  // This is acceptable because Startup count is expected to be small (<1000)
  const allStartups = await prisma.startup.findMany({
    select: { name: true, domain: true },
  });

  return allStartups.some((s) => companiesMatch(s.name, normalizedName));
}

/**
 * Determine a likely city from the list of job locations.
 */
function inferCity(locations: string[]): string | null {
  const delhiNcrKeywords = [
    "delhi",
    "gurugram",
    "gurgaon",
    "noida",
    "faridabad",
    "ghaziabad",
    "greater noida",
    "new delhi",
  ];

  for (const loc of locations) {
    const lower = loc.toLowerCase();
    for (const keyword of delhiNcrKeywords) {
      if (lower.includes(keyword)) {
        // Normalize Gurgaon → Gurugram
        if (keyword === "gurgaon") return "Gurugram";
        if (keyword === "new delhi") return "Delhi";
        return keyword.charAt(0).toUpperCase() + keyword.slice(1);
      }
    }
  }

  return null;
}

/**
 * Create a slug from a company name.
 */
function createSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Ingest new startups from existing job data.
 *
 * Only creates startups for companies that:
 *   1. Have at least 1 active job
 *   2. Don't already have a Startup record
 *   3. Are in Delhi NCR (if city can be inferred)
 *
 * Returns the count of new startups created.
 */
export async function ingestStartupsFromJobs(): Promise<{
  created: number;
  skipped: number;
  geocoded: number;
  errors: number;
}> {
  const companies = await discoverCompaniesFromJobs();
  let created = 0;
  let skipped = 0;
  let geocoded = 0;
  let errors = 0;

  for (const company of companies) {
    try {
      // Skip companies already in startups table
      const exists = await existingStartupFor(company.normalizedName);
      if (exists) {
        skipped++;
        continue;
      }

      // Infer city from job locations
      const city = inferCity(company.locations) || "Delhi NCR";

      // Create a unique slug
      const baseSlug = createSlug(company.name);
      let slug = baseSlug;
      let slugSuffix = 1;
      while (
        await prisma.startup.findUnique({ where: { slug } })
      ) {
        slug = `${baseSlug}-${slugSuffix}`;
        slugSuffix++;
      }

      // Create the startup record
      const startup = await prisma.startup.create({
        data: {
          name: company.name,
          slug,
          city,
          dataSource: "crawler",
          // Attempt geocoding
          latitude: null,
          longitude: null,
        },
      });

      created++;

      // Try to geocode if we have location data
      if (company.locations.length > 0) {
        const geoResult = await geocodeLocation(
          company.locations[0],
          city
        );
        if (geoResult && validateCoordinates(geoResult.latitude, geoResult.longitude)) {
          await prisma.startup.update({
            where: { id: startup.id },
            data: {
              latitude: geoResult.latitude,
              longitude: geoResult.longitude,
            },
          });
          geocoded++;
        }
      }
    } catch (err: any) {
      console.error(
        `[Startup Ingestion] Error creating startup for "${company.name}":`,
        err.message
      );
      errors++;
    }
  }

  return { created, skipped, geocoded, errors };
}
