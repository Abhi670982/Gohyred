/**
 * Seed Delhi NCR Verified Startups
 *
 * Imports 464 verified Delhi NCR startups and VC offices from src/data/delhi-startups.json.
 * Upserts startups into `startups` and creates verified `startup_locations` records.
 * Computes matching activeJobCount from existing Job records.
 */

import { prisma } from "../src/lib/prisma";
import fs from "fs";
import path from "path";
import type { FundingStage, LocationPrecision } from "@prisma/client";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { isValidLogoUrl } from "../src/lib/startup-radar/logo-resolver";

interface RawDelhiStartup {
  id: string;
  slug: string;
  name: string;
  type?: string;
  website?: string | null;
  description?: string | null;
  sector?: string | null;
  stage?: string | null;
  last_funding?: string | null;
  founded?: number | null;
  founders?: string | null;
  address?: string | null;
  city?: string | null;
  area?: string | null;
  address_precision?: string | null;
  lat: number;
  lng: number;
  logo_url?: string | null;
}

function mapFundingStage(stage: string | null | undefined): FundingStage {
  const s = (stage || "").toLowerCase().trim();
  if (s.includes("pre-seed") || s.includes("pre_seed")) return "pre_seed";
  if (s === "seed") return "seed";
  if (s.includes("series a")) return "series_a";
  if (s.includes("series b")) return "series_b";
  if (s.includes("series c") || s.includes("series d")) return "series_c";
  if (s.includes("bootstrapped")) return "bootstrapped";
  if (s.includes("growth") || s.includes("public") || s.includes("acquired")) return "growth";
  return "unknown";
}

function extractDomain(website: string | null | undefined): string | null {
  if (!website) return null;
  try {
    const url = new URL(website.startsWith("http") ? website : `https://${website}`);
    return url.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

async function main() {
  const dataPath = path.resolve(__dirname, "../src/data/delhi-startups.json");
  if (!fs.existsSync(dataPath)) {
    console.error("Dataset not found at:", dataPath);
    process.exit(1);
  }

  const rawListings: RawDelhiStartup[] = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  console.log(`Loaded ${rawListings.length} startups from ${dataPath}`);

  let createdCount = 0;
  let updatedCount = 0;
  let locationsCreated = 0;

  for (const item of rawListings) {
    const domain = extractDomain(item.website);
    const logo = item.logo_url && isValidLogoUrl(item.logo_url) ? item.logo_url.trim() : null;

    const stage = mapFundingStage(item.stage);
    const precision: LocationPrecision =
      item.address_precision === "exact" ? "EXACT_ADDRESS" : "CITY";

    // 1. Check if startup exists by slug, name or domain
    const existing = await prisma.startup.findFirst({
      where: {
        OR: [
          { slug: item.slug },
          { name: { equals: item.name.trim(), mode: "insensitive" } },
          ...(domain ? [{ domain: domain }] : []),
        ],
      },
    });

    let startupId: string;

    if (existing) {
      startupId = existing.id;
      // Update with verified coordinates & information
      await prisma.startup.update({
        where: { id: existing.id },
        data: {
          name: existing.name || item.name.trim(),
          description: existing.description || item.description,
          website: existing.website || item.website,
          domain: existing.domain || domain,
          logoUrl: existing.logoUrl || logo,
          sector: existing.sector || item.sector,
          fundingStage: existing.fundingStage !== "unknown" ? existing.fundingStage : stage,
          location: item.address || existing.location,
          area: item.area || existing.area,
          city: item.city || existing.city || "Delhi NCR",
          latitude: item.lat,
          longitude: item.lng,
          verified: true,
          dataSource: existing.dataSource === "crawler" ? "crawler" : "imported",
        },
      });
      updatedCount++;
    } else {
      // Create new startup
      const created = await prisma.startup.create({
        data: {
          name: item.name.trim(),
          slug: item.slug,
          website: item.website,
          domain,
          logoUrl: logo,
          description: item.description,
          sector: item.sector,
          fundingStage: stage,
          location: item.address,
          area: item.area,
          city: item.city || "Delhi NCR",
          latitude: item.lat,
          longitude: item.lng,
          verified: true,
          dataSource: "imported",
          activeJobCount: 0,
        },
      });
      startupId = created.id;
      createdCount++;
    }

    // 2. Upsert verified StartupLocation
    const existingLoc = await prisma.startupLocation.findFirst({
      where: { startupId },
    });

    if (existingLoc) {
      await prisma.startupLocation.update({
        where: { id: existingLoc.id },
        data: {
          address: item.address || existingLoc.address,
          streetAddress: item.address || existingLoc.streetAddress,
          city: item.city || existingLoc.city,
          latitude: item.lat,
          longitude: item.lng,
          precision,
          verified: true,
          isPrimary: true,
          isRadarEligible: true,
          source: existingLoc.source === "MANUAL" ? "MANUAL" : "IMPORTED",
        },
      });
    } else {
      await prisma.startupLocation.create({
        data: {
          startupId,
          address: item.address,
          streetAddress: item.address,
          city: item.city,
          latitude: item.lat,
          longitude: item.lng,
          precision,
          verified: true,
          isPrimary: true,
          isRadarEligible: true,
          source: "IMPORTED",
          confidence: 0.95,
        },
      });
      locationsCreated++;
    }

    // 3. Compute active jobs matching this startup
    const norm = normalizeCompanyName(item.name);
    const matchingJobs = await prisma.job.count({
      where: {
        isActive: true,
        OR: [
          { company: { equals: item.name.trim(), mode: "insensitive" } },
          ...(norm ? [{ normalizedCompany: norm }] : []),
        ],
      },
    });

    if (matchingJobs > 0) {
      await prisma.startup.update({
        where: { id: startupId },
        data: { activeJobCount: matchingJobs },
      });
    }
  }

  console.log(
    `[Seed Complete] Created: ${createdCount}, Updated: ${updatedCount}, New Locations: ${locationsCreated}`
  );

  // Invalidate cache
  await invalidateStartupRadarCache();
  console.log("[Cache Invalidated] Startup Radar cache purged.");
}

main()
  .catch((err) => {
    console.error("Seed error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
