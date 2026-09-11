import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { Prisma, StartupSubmissionStatus, AdStatus } from "@prisma/client";
import { safeErrorResponse } from "@/lib/security";

export const dynamic = "force-dynamic";

function mapDirectoryItem(item: any) {
  return {
    id: item.id,
    submissionType: "DIRECTORY" as const,
    startupName: item.startupName,
    website: item.website,
    hiringUrl: item.hiringUrl,
    shortDescription: item.shortDescription,
    category: item.category,
    logoUrl: item.logoUrl,
    location: item.location,
    foundedYear: item.foundedYear,
    submitterEmail: item.submitterEmail,
    submitterPhone: null,
    status: item.status as "PENDING" | "APPROVED" | "REJECTED",
    userId: item.userId,
    reviewedBy: item.reviewedBy,
    reviewedAt: item.reviewedAt ? item.reviewedAt.toISOString() : null,
    rejectionReason: item.rejectionReason,
    promotedStartupId: item.promotedStartupId,
    createdAt: item.createdAt.toISOString(),
    // Promotion specific:
    adTitle: null,
    adDescription: null,
    ctaText: null,
    destinationUrl: null,
    bannerUrl: null,
    placement: null,
    startDate: null,
    endDate: null,
    linkedinUrl: null,
    user: item.user,
  };
}

function mapPromotionItem(item: any) {
  let mappedStatus: "PENDING" | "APPROVED" | "REJECTED" = "PENDING";
  if (item.status === "APPROVED") {
    mappedStatus = "APPROVED";
  } else if (item.status === "REJECTED" || item.status === "CANCELLED" || item.status === "EXPIRED") {
    mappedStatus = "REJECTED";
  }

  return {
    id: item.id,
    submissionType: "PROMOTION" as const,
    startupName: item.companyName,
    website: item.companyWebsite,
    hiringUrl: item.destinationUrl,
    shortDescription: item.description || item.adDescription,
    category: item.industry || "Promotion",
    logoUrl: item.logoUrl,
    location: item.location,
    foundedYear: null,
    submitterEmail: item.companyEmail,
    submitterPhone: item.companyPhone,
    status: mappedStatus,
    userId: item.userId,
    reviewedBy: null,
    reviewedAt: (item.approvedAt || item.rejectedAt) ? (item.approvedAt || item.rejectedAt).toISOString() : null,
    rejectionReason: item.adminNotes,
    promotedStartupId: null,
    createdAt: item.createdAt.toISOString(),
    // Promotion specific:
    adTitle: item.adTitle,
    adDescription: item.adDescription,
    ctaText: item.ctaText || "Learn More",
    destinationUrl: item.destinationUrl,
    bannerUrl: item.bannerUrl,
    placement: item.placement,
    startDate: item.startDate ? item.startDate.toISOString() : null,
    endDate: item.endDate ? item.endDate.toISOString() : null,
    linkedinUrl: item.linkedinUrl,
    user: item.user,
  };
}

// GET - List startup submissions and promotions with search, status filter, type filter, and pagination
export async function GET(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "10", 10)));
    const search = (searchParams.get("q") || "").trim();
    const statusParam = (searchParams.get("status") || "").trim().toUpperCase();
    const typeParam = (searchParams.get("type") || "ALL").trim().toUpperCase(); // "ALL" | "PROMOTIONS" | "DIRECTORY"

    const skip = (page - 1) * limit;

    // ── 1. Directory Submissions Where Filter ──
    const dirAnd: Prisma.StartupSubmissionWhereInput[] = [];
    if (statusParam && ["PENDING", "APPROVED", "REJECTED"].includes(statusParam)) {
      dirAnd.push({ status: statusParam as StartupSubmissionStatus });
    }
    if (search) {
      dirAnd.push({
        OR: [
          { startupName: { contains: search, mode: "insensitive" } },
          { website: { contains: search, mode: "insensitive" } },
          { submitterEmail: { contains: search, mode: "insensitive" } },
          { category: { contains: search, mode: "insensitive" } },
          { location: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    const dirWhere: Prisma.StartupSubmissionWhereInput = dirAnd.length > 0 ? { AND: dirAnd } : {};

    // ── 2. Promotion Requests Where Filter ──
    const promoAnd: Prisma.AdvertisingRequestWhereInput[] = [];
    if (statusParam && ["PENDING", "APPROVED", "REJECTED"].includes(statusParam)) {
      if (statusParam === "REJECTED") {
        promoAnd.push({ status: { in: ["REJECTED", "CANCELLED", "EXPIRED"] } });
      } else {
        promoAnd.push({ status: statusParam as AdStatus });
      }
    }
    if (search) {
      promoAnd.push({
        OR: [
          { companyName: { contains: search, mode: "insensitive" } },
          { companyWebsite: { contains: search, mode: "insensitive" } },
          { companyEmail: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
          { industry: { contains: search, mode: "insensitive" } },
          { location: { contains: search, mode: "insensitive" } },
          { adTitle: { contains: search, mode: "insensitive" } },
          { adDescription: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    const promoWhere: Prisma.AdvertisingRequestWhereInput = promoAnd.length > 0 ? { AND: promoAnd } : {};

    // ── 3. Fetch Counts & Items Based on Type Filter ──
    const includeDir = typeParam === "ALL" || typeParam === "DIRECTORY";
    const includePromo = typeParam === "ALL" || typeParam === "PROMOTIONS";

    const [
      dirCounts,
      promoCounts,
      dirTotal,
      promoTotal,
      dirItems,
      promoItems,
    ] = await Promise.all([
      prisma.startupSubmission.groupBy({
        by: ["status"],
        _count: { status: true },
      }),
      prisma.advertisingRequest.groupBy({
        by: ["status"],
        _count: { status: true },
      }),
      includeDir ? prisma.startupSubmission.count({ where: dirWhere }) : Promise.resolve(0),
      includePromo ? prisma.advertisingRequest.count({ where: promoWhere }) : Promise.resolve(0),
      includeDir
        ? prisma.startupSubmission.findMany({
            where: dirWhere,
            orderBy: { createdAt: "desc" },
            skip: typeParam === "DIRECTORY" ? skip : 0,
            take: typeParam === "DIRECTORY" ? limit : skip + limit,
            include: {
              user: { select: { id: true, fullName: true, email: true } },
            },
          })
        : Promise.resolve([]),
      includePromo
        ? prisma.advertisingRequest.findMany({
            where: promoWhere,
            orderBy: { createdAt: "desc" },
            skip: typeParam === "PROMOTIONS" ? skip : 0,
            take: typeParam === "PROMOTIONS" ? limit : skip + limit,
            include: {
              user: { select: { id: true, fullName: true, email: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    // Compute consolidated status counts
    const statusCounts = {
      ALL: 0,
      PENDING: 0,
      APPROVED: 0,
      REJECTED: 0,
    };

    if (includeDir) {
      dirCounts.forEach((c) => {
        if (c.status in statusCounts) {
          statusCounts[c.status as keyof typeof statusCounts] += c._count.status;
        }
        statusCounts.ALL += c._count.status;
      });
    }

    if (includePromo) {
      promoCounts.forEach((c) => {
        if (c.status === "APPROVED") {
          statusCounts.APPROVED += c._count.status;
        } else if (c.status === "PENDING") {
          statusCounts.PENDING += c._count.status;
        } else if (c.status === "REJECTED" || c.status === "CANCELLED" || c.status === "EXPIRED") {
          statusCounts.REJECTED += c._count.status;
        }
        statusCounts.ALL += c._count.status;
      });
    }

    // Combine and sort items
    const mappedDir = dirItems.map(mapDirectoryItem);
    const mappedPromo = promoItems.map(mapPromotionItem);

    let unifiedList = [...mappedDir, ...mappedPromo];
    unifiedList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    // Paginate unified list
    const total = dirTotal + promoTotal;
    const paginatedSubmissions = typeParam === "ALL"
      ? unifiedList.slice(skip, skip + limit)
      : unifiedList;

    const pages = Math.ceil(total / limit) || 1;

    // Counts by type
    const totalDirCount = dirCounts.reduce((acc, curr) => acc + curr._count.status, 0);
    const totalPromoCount = promoCounts.reduce((acc, curr) => acc + curr._count.status, 0);

    return NextResponse.json({
      success: true,
      data: {
        submissions: paginatedSubmissions,
        total,
        page,
        pages,
        counts: statusCounts,
        countsByType: {
          ALL: totalDirCount + totalPromoCount,
          PROMOTIONS: totalPromoCount,
          DIRECTORY: totalDirCount,
        },
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to retrieve startup submissions");
  }
}
