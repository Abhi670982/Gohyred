import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { FundingStage, StartupDataSource } from "@prisma/client";
import { safeErrorResponse } from "@/lib/security";
import { invalidateStartupRadarCache } from "@/lib/startup-radar/cache";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/startups/[id]
 *
 * Full startup detail including location registry rows, enrichment state,
 * and review history.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Startup ID is required" }, { status: 400 });
    }

    const startup = await prisma.startup.findUnique({
      where: { id },
      include: {
        locations: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        },
        locationEnrichment: true,
      },
    });

    if (!startup) {
      return NextResponse.json({ success: false, error: "Startup not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: startup,
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch startup details");
  }
}

/**
 * PATCH /api/admin/startups/[id]
 *
 * Update startup metadata or execute review / verification / data quality actions.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Startup ID is required" }, { status: 400 });
    }

    const existing = await prisma.startup.findUnique({
      where: { id },
      select: { id: true, verified: true, isDeleted: true },
    });

    if (!existing) {
      return NextResponse.json({ success: false, error: "Startup not found" }, { status: 404 });
    }

    const body = await req.json();
    const updateData: Record<string, any> = {};

    // Standard metadata fields
    if (typeof body.name === "string" && body.name.trim()) {
      updateData.name = body.name.trim();
    }
    if (body.website !== undefined) {
      const site = typeof body.website === "string" && body.website.trim() ? body.website.trim() : null;
      updateData.website = site ? (site.startsWith("http") ? site : `https://${site}`) : null;
      if (site) {
        try {
          const urlObj = new URL(site.startsWith("http") ? site : `https://${site}`);
          updateData.domain = urlObj.hostname.replace(/^www\./, "").toLowerCase();
        } catch {}
      } else {
        updateData.domain = null;
      }
    }
    if (body.domain !== undefined) {
      updateData.domain = typeof body.domain === "string" && body.domain.trim() ? body.domain.trim().toLowerCase() : null;
    }
    if (body.logoUrl !== undefined) {
      updateData.logoUrl = typeof body.logoUrl === "string" && body.logoUrl.trim() ? body.logoUrl.trim() : null;
    }
    if (body.description !== undefined) {
      updateData.description = typeof body.description === "string" ? body.description.trim() : null;
    }
    if (body.sector !== undefined) {
      updateData.sector = typeof body.sector === "string" ? body.sector.trim() : null;
    }
    if (body.fundingStage !== undefined && Object.values(FundingStage).includes(body.fundingStage)) {
      updateData.fundingStage = body.fundingStage as FundingStage;
    }
    if (body.employeeCountRange !== undefined) {
      updateData.employeeCountRange = typeof body.employeeCountRange === "string" ? body.employeeCountRange.trim() : null;
    }
    if (body.city !== undefined) {
      updateData.city = typeof body.city === "string" && body.city.trim() ? body.city.trim() : "Delhi NCR";
    }
    if (body.area !== undefined) {
      updateData.area = typeof body.area === "string" && body.area.trim() ? body.area.trim() : null;
    }

    // Action-based or flag-based updates
    if (body.action) {
      const now = new Date();
      switch (body.action) {
        case "verify":
          updateData.verified = true;
          updateData.lastVerifiedAt = now;
          updateData.reviewedByAdminId = admin.id;
          updateData.reviewedByAdminEmail = admin.email;
          updateData.reviewedAt = now;
          break;
        case "unverify":
          updateData.verified = false;
          updateData.reviewedByAdminId = admin.id;
          updateData.reviewedByAdminEmail = admin.email;
          updateData.reviewedAt = now;
          break;
        case "mark_suspicious_website":
          updateData.isSuspiciousWebsite = true;
          if (body.reason) updateData.needsReviewReason = body.reason;
          break;
        case "clear_suspicious_website":
          updateData.isSuspiciousWebsite = false;
          break;
        case "mark_suspicious_location":
          updateData.isSuspiciousLocation = true;
          if (body.reason) updateData.needsReviewReason = body.reason;
          break;
        case "clear_suspicious_location":
          updateData.isSuspiciousLocation = false;
          break;
        case "request_review":
          updateData.needsReviewReason = typeof body.reason === "string" ? body.reason : "Flagged for manual review";
          break;
        case "resolve_review":
          updateData.needsReviewReason = null;
          updateData.reviewedByAdminId = admin.id;
          updateData.reviewedByAdminEmail = admin.email;
          updateData.reviewedAt = now;
          break;
      }
    } else {
      if (typeof body.verified === "boolean") {
        updateData.verified = body.verified;
        if (body.verified) updateData.lastVerifiedAt = new Date();
      }
      if (typeof body.isSuspiciousWebsite === "boolean") {
        updateData.isSuspiciousWebsite = body.isSuspiciousWebsite;
      }
      if (typeof body.isSuspiciousLocation === "boolean") {
        updateData.isSuspiciousLocation = body.isSuspiciousLocation;
      }
      if (body.needsReviewReason !== undefined) {
        updateData.needsReviewReason = typeof body.needsReviewReason === "string" && body.needsReviewReason.trim()
          ? body.needsReviewReason.trim()
          : null;
      }
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: true, message: "No changes requested", data: existing });
    }

    const updated = await prisma.startup.update({
      where: { id },
      data: updateData,
      include: {
        locations: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        },
        locationEnrichment: true,
      },
    });

    // ── Location & Coordinate Synchronization ──────────────────────────────
    // When an admin updates physical address or provides coordinates, create/update StartupLocation
    let markerChanged = false;

    const hasLat = body.latitude !== undefined && body.latitude !== null && body.latitude !== "";
    const hasLng = body.longitude !== undefined && body.longitude !== null && body.longitude !== "";

    if (hasLat && hasLng) {
      const lat = typeof body.latitude === "number" ? body.latitude : Number(body.latitude);
      const lng = typeof body.longitude === "number" ? body.longitude : Number(body.longitude);

      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const { syncRadarFlags } = await import("@/lib/startup-radar/location-registry");
        const addressText = body.area || body.address || updated.area || updated.location || updated.city || "Delhi NCR";
        const now = new Date();

        const existingLoc = await prisma.startupLocation.findFirst({
          where: { startupId: id },
          orderBy: { createdAt: "desc" },
        });

        if (existingLoc) {
          await prisma.startupLocation.update({
            where: { id: existingLoc.id },
            data: {
              latitude: lat,
              longitude: lng,
              address: addressText,
              streetAddress: addressText,
              precision: "EXACT_ADDRESS",
              verified: true,
              isRadarEligible: true,
              source: "MANUAL",
              verifiedByAdminId: admin.id,
              verifiedByAdminEmail: admin.email,
              lastVerifiedAt: now,
            },
          });
        } else {
          await prisma.startupLocation.create({
            data: {
              startupId: id,
              latitude: lat,
              longitude: lng,
              address: addressText,
              streetAddress: addressText,
              city: updated.city,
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
        }

        await prisma.startupLocationEnrichment.upsert({
          where: { startupId: id },
          create: {
            id: `enrichment-${id}`,
            startupId: id,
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

        await syncRadarFlags(id);
        markerChanged = true;
      }
    } else if (body.area !== undefined || body.address !== undefined) {
      const rawAddress = (body.area || body.address || "").trim();
      if (rawAddress) {
        const { parseAddressComponents } = await import("@/lib/startup-radar/address");
        const { resolveAddressCoordinates, isWithinDelhiNcr, syncRadarFlags } = await import("@/lib/startup-radar/location-registry");
        const parsed = parseAddressComponents(rawAddress);

        if (parsed && parsed.isStreetLevel) {
          const resolved = await resolveAddressCoordinates(parsed.address, parsed.city || updated.city);
          const now = new Date();
          const lat = resolved?.latitude ?? null;
          const lng = resolved?.longitude ?? null;
          const isEligible = lat != null && lng != null && isWithinDelhiNcr(lat, lng);

          const existingLoc = await prisma.startupLocation.findFirst({
            where: { startupId: id },
            orderBy: { createdAt: "desc" },
          });

          if (existingLoc) {
            // Downgrade protection: do not overwrite manual verified location unless this update is admin manual
            await prisma.startupLocation.update({
              where: { id: existingLoc.id },
              data: {
                address: parsed.address,
                streetAddress: parsed.streetAddress || parsed.address,
                city: parsed.city || existingLoc.city || updated.city,
                region: parsed.region,
                postalCode: parsed.postalCode,
                latitude: lat,
                longitude: lng,
                precision: parsed.precision,
                verified: lat != null && lng != null,
                isRadarEligible: isEligible,
                source: "MANUAL",
                geocodeError: lat == null ? "Geocoder could not resolve address." : null,
                verifiedByAdminId: admin.id,
                verifiedByAdminEmail: admin.email,
                lastVerifiedAt: now,
              },
            });
          } else {
            await prisma.startupLocation.create({
              data: {
                startupId: id,
                address: parsed.address,
                streetAddress: parsed.streetAddress || parsed.address,
                city: parsed.city || updated.city,
                region: parsed.region,
                postalCode: parsed.postalCode,
                country: parsed.country,
                latitude: lat,
                longitude: lng,
                precision: parsed.precision,
                confidence: lat != null ? 0.95 : null,
                verified: lat != null && lng != null,
                isRadarEligible: isEligible,
                source: "MANUAL",
                geocodeError: lat == null ? "Geocoder could not resolve address." : null,
                verifiedByAdminId: admin.id,
                verifiedByAdminEmail: admin.email,
                lastVerifiedAt: now,
                firstSeenAt: now,
              },
            });
          }

          const flags = await syncRadarFlags(id);
          if (flags.eligible > 0) markerChanged = true;
        }
      }
    }

    // Invalidate public radar cache if verified, publish status altered, or marker changed
    if (markerChanged || updateData.verified !== undefined || updateData.city !== undefined || updateData.isDeleted !== undefined) {
      try {
        await invalidateStartupRadarCache();
      } catch (err) {
        console.warn("[Admin Startups] Cache invalidation error:", err);
      }
    }

    return NextResponse.json({
      success: true,
      data: updated,
      message: "Startup updated successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update startup");
  }
}

/**
 * DELETE /api/admin/startups/[id]
 *
 * Soft-deletes a startup (isDeleted = true). Never hard-deletes.
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json({ success: false, error: "Startup ID is required" }, { status: 400 });
    }

    let reason: string | null = null;
    try {
      const body = await req.json();
      if (typeof body?.reason === "string" && body.reason.trim()) {
        reason = body.reason.trim();
      }
    } catch {}

    const startup = await prisma.startup.update({
      where: { id },
      data: {
        isDeleted: true,
        deletedAt: new Date(),
        deletedBy: admin.email || admin.id,
        rejectionReason: reason,
      },
    });

    try {
      await invalidateStartupRadarCache();
    } catch (err) {
      console.warn("[Admin Startups] Cache invalidation warning:", err);
    }

    return NextResponse.json({
      success: true,
      data: startup,
      message: "Startup soft-deleted successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to remove startup");
  }
}
