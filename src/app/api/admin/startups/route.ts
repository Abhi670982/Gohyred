import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { Prisma, StartupDataSource, FundingStage } from "@prisma/client";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

/**
 * GET /api/admin/startups
 *
 * Admin Startup Management master list with data-quality categories,
 * searching, filtering, and bounded pagination.
 */
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const search = (searchParams.get("q") || "").trim();
    const category = (searchParams.get("category") || "ALL").trim().toUpperCase();
    const dataSource = searchParams.get("dataSource") || "";
    const verifiedParam = searchParams.get("verified");
    const city = (searchParams.get("city") || "").trim();

    const skip = (page - 1) * limit;

    const andConditions: Prisma.StartupWhereInput[] = [];

    // Category filter logic (non-mutually-exclusive in data model, selectable as filter)
    switch (category) {
      case "WEBSITE_MISSING":
        andConditions.push({ isDeleted: false });
        andConditions.push({ OR: [{ website: null }, { website: "" }] });
        break;
      case "ADDRESS_MISSING":
        andConditions.push({ isDeleted: false });
        andConditions.push({ locations: { none: {} } });
        break;
      case "NO_MARKER":
        andConditions.push({ isDeleted: false });
        andConditions.push({ locations: { none: { isRadarEligible: true } } });
        break;
      case "SUSPICIOUS_WEBSITE":
        andConditions.push({ isDeleted: false });
        andConditions.push({ isSuspiciousWebsite: true });
        break;
      case "SUSPICIOUS_LOCATION":
        andConditions.push({ isDeleted: false });
        andConditions.push({ isSuspiciousLocation: true });
        break;
      case "NEEDS_REVIEW":
        andConditions.push({ isDeleted: false });
        andConditions.push({
          OR: [
            { needsReviewReason: { not: null } },
            { isSuspiciousWebsite: true },
            { isSuspiciousLocation: true },
          ],
        });
        break;
      case "VERIFIED":
        andConditions.push({ isDeleted: false });
        andConditions.push({ verified: true });
        break;
      case "REMOVED":
        andConditions.push({ isDeleted: true });
        break;
      case "ALL":
      default:
        // Default view shows active startups unless removed filter specified
        if (searchParams.get("includeRemoved") !== "true") {
          andConditions.push({ isDeleted: false });
        }
        break;
    }

    // Search query
    if (search) {
      andConditions.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { domain: { contains: search, mode: "insensitive" } },
          { website: { contains: search, mode: "insensitive" } },
          { slug: { contains: search, mode: "insensitive" } },
        ],
      });
    }

    // Secondary filters
    if (dataSource && Object.values(StartupDataSource).includes(dataSource as StartupDataSource)) {
      andConditions.push({ dataSource: dataSource as StartupDataSource });
    }

    if (verifiedParam === "true") {
      andConditions.push({ verified: true });
    } else if (verifiedParam === "false") {
      andConditions.push({ verified: false });
    }

    if (city && city !== "all") {
      andConditions.push({ city: { contains: city, mode: "insensitive" } });
    }

    const where: Prisma.StartupWhereInput = andConditions.length > 0 ? { AND: andConditions } : {};

    // Execute queries and badge counts in parallel
    const [
      items,
      total,
      allCount,
      websiteMissingCount,
      addressMissingCount,
      noMarkerCount,
      suspiciousWebsiteCount,
      suspiciousLocationCount,
      needsReviewCount,
      verifiedCount,
      removedCount,
    ] = await Promise.all([
      prisma.startup.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          slug: true,
          logoUrl: true,
          website: true,
          domain: true,
          description: true,
          sector: true,
          fundingStage: true,
          employeeCountRange: true,
          city: true,
          area: true,
          verified: true,
          dataSource: true,
          activeJobCount: true,
          isWebsiteReachable: true,
          websiteHttpCode: true,
          websiteTlsValid: true,
          websiteCheckedAt: true,
          isSuspiciousWebsite: true,
          isSuspiciousLocation: true,
          needsReviewReason: true,
          reviewedByAdminEmail: true,
          reviewedAt: true,
          lastVerifiedAt: true,
          isDeleted: true,
          deletedAt: true,
          deletedBy: true,
          rejectionReason: true,
          createdAt: true,
          updatedAt: true,
          locations: {
            select: {
              id: true,
              address: true,
              city: true,
              precision: true,
              isRadarEligible: true,
              isPrimary: true,
              verified: true,
              source: true,
            },
          },
        },
      }),
      prisma.startup.count({ where }),
      prisma.startup.count({ where: { isDeleted: false } }),
      prisma.startup.count({ where: { isDeleted: false, OR: [{ website: null }, { website: "" }] } }),
      prisma.startup.count({ where: { isDeleted: false, locations: { none: {} } } }),
      prisma.startup.count({ where: { isDeleted: false, locations: { none: { isRadarEligible: true } } } }),
      prisma.startup.count({ where: { isDeleted: false, isSuspiciousWebsite: true } }),
      prisma.startup.count({ where: { isDeleted: false, isSuspiciousLocation: true } }),
      prisma.startup.count({
        where: {
          isDeleted: false,
          OR: [
            { needsReviewReason: { not: null } },
            { isSuspiciousWebsite: true },
            { isSuspiciousLocation: true },
          ],
        },
      }),
      prisma.startup.count({ where: { isDeleted: false, verified: true } }),
      prisma.startup.count({ where: { isDeleted: true } }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return NextResponse.json({
      success: true,
      data: {
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages,
        },
        counts: {
          ALL: allCount,
          WEBSITE_MISSING: websiteMissingCount,
          ADDRESS_MISSING: addressMissingCount,
          NO_MARKER: noMarkerCount,
          SUSPICIOUS_WEBSITE: suspiciousWebsiteCount,
          SUSPICIOUS_LOCATION: suspiciousLocationCount,
          NEEDS_REVIEW: needsReviewCount,
          VERIFIED: verifiedCount,
          REMOVED: removedCount,
        },
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load startups list");
  }
}

/**
 * POST /api/admin/startups
 *
 * Direct manual creation of a startup record by administrator.
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      return NextResponse.json({ success: false, error: "Startup name is required" }, { status: 400 });
    }

    const baseSlug = createSlug(name);
    let slug = baseSlug || "startup";
    let suffix = 1;
    while (await prisma.startup.findUnique({ where: { slug } })) {
      slug = `${baseSlug}-${suffix}`;
      suffix++;
    }

    const website = typeof body.website === "string" && body.website.trim() ? body.website.trim() : null;
    let domain: string | null = null;
    if (website) {
      try {
        const urlObj = new URL(website.startsWith("http") ? website : `https://${website}`);
        domain = urlObj.hostname.replace(/^www\./, "").toLowerCase();
      } catch {
        domain = typeof body.domain === "string" ? body.domain.trim().toLowerCase() : null;
      }
    } else if (typeof body.domain === "string" && body.domain.trim()) {
      domain = body.domain.trim().toLowerCase();
    }

    const fundingStage = Object.values(FundingStage).includes(body.fundingStage)
      ? (body.fundingStage as FundingStage)
      : FundingStage.unknown;

    const verified = Boolean(body.verified);

    const startup = await prisma.startup.create({
      data: {
        name,
        slug,
        website: website ? (website.startsWith("http") ? website : `https://${website}`) : null,
        domain,
        logoUrl: typeof body.logoUrl === "string" && body.logoUrl.trim() ? body.logoUrl.trim() : null,
        description: typeof body.description === "string" ? body.description.trim() : null,
        sector: typeof body.sector === "string" ? body.sector.trim() : "Technology",
        fundingStage,
        employeeCountRange: typeof body.employeeCountRange === "string" ? body.employeeCountRange.trim() : null,
        city: typeof body.city === "string" && body.city.trim() ? body.city.trim() : "Delhi NCR",
        area: typeof body.area === "string" && body.area.trim() ? body.area.trim() : null,
        verified,
        dataSource: StartupDataSource.manual,
        reviewedByAdminId: admin.id,
        reviewedByAdminEmail: admin.email,
        reviewedAt: new Date(),
        lastVerifiedAt: verified ? new Date() : null,
      },
    });

    // Handle initial location & coordinates if provided by admin
    const hasLat = body.latitude !== undefined && body.latitude !== null && body.latitude !== "";
    const hasLng = body.longitude !== undefined && body.longitude !== null && body.longitude !== "";

    if (hasLat && hasLng) {
      const lat = typeof body.latitude === "number" ? body.latitude : Number(body.latitude);
      const lng = typeof body.longitude === "number" ? body.longitude : Number(body.longitude);

      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const { syncRadarFlags } = await import("@/lib/startup-radar/location-registry");
        const addressText = body.area || body.address || startup.area || startup.location || startup.city || "Delhi NCR";
        const now = new Date();

        await prisma.startupLocation.create({
          data: {
            startupId: startup.id,
            latitude: lat,
            longitude: lng,
            address: addressText,
            streetAddress: addressText,
            city: startup.city,
            country: "India",
            precision: "EXACT_ADDRESS",
            confidence: 0.95,
            verified: true,
            isRadarEligible: true,
            source: "MANUAL",
            verifiedByAdminId: admin.id,
            verifiedByAdminEmail: admin.email,
            lastVerifiedAt: now,
            firstSeenAt: now,
          },
        });

        await prisma.startupLocationEnrichment.upsert({
          where: { startupId: startup.id },
          create: {
            id: `enrichment-${startup.id}`,
            startupId: startup.id,
            status: "SUCCEEDED",
            adminState: "ADMIN_RESOLVED",
            adminResolvedAt: now,
            adminResolvedBy: admin.email,
            locationsFound: 1,
            locationsRadarEligible: 1,
          },
          update: {
            adminState: "ADMIN_RESOLVED",
            adminResolvedAt: now,
            adminResolvedBy: admin.email,
            status: "SUCCEEDED",
            nextAttemptAt: null,
            lastError: null,
            lastErrorCategory: null,
            cooldownReason: null,
          },
        });

        await syncRadarFlags(startup.id);
      }
    }

    try {
      await invalidateStartupRadarCache();
    } catch (err) {
      console.warn("[Admin Startups] Cache invalidation warning:", err);
    }

    return NextResponse.json({
      success: true,
      data: startup,
      message: "Startup created successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create startup");
  }
}
