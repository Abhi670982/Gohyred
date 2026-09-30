import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import { verifyAndStoreAdminLocation } from "@/lib/startup-radar/admin-location-review";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/startup-locations/[id]/verify
 *
 * Admin-only: verify + store a manually provided physical address.
 *
 * Server-side flow (frontend is NEVER trusted):
 *   1. requireAdminWithMfa() authorization (admin + MFA elevation)
 *   2. validate startup id + address payload (length/content caps)
 *   3. validate address quality (reject city-only / PIN-only / company name)
 *   4. resolve coordinates:
 *        - manual pin mode (latitude+longitude present): ZERO geocoder
 *          calls — coordinates validated server-side (finite, in-range,
 *          inside Delhi NCR) and saved exactly as selected
 *        - geocode mode: ONE call via the shared bounded resolver (Redis
 *          cache absorbs identical retries)
 *   5. strict verification: hit corroboration (geocode mode),
 *      street-level category, India, Delhi NCR bounds
 *   6. one small transaction: location upsert + enrichment ADMIN_RESOLVED
 *   7. deterministic Radar flag sync (primary/eligibility)
 *   8. Radar cache invalidated EXACTLY ONCE, only when the marker set changed
 *
 * Failure at any verification step → no marker, no invalidation, the company
 * stays in the queue with a specific reason returned to the admin. A geocoder
 * miss returns code "geocode_failed" with guidance to use the manual-pin
 * fallback (a valid address is NOT called invalid).
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { admin, errorResponse } = await requireAdminWithMfa(req);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!id || typeof id !== "string" || id.length > 64) {
      return NextResponse.json(
        { success: false, error: "Invalid startup id." },
        { status: 400 }
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON body." },
        { status: 400 }
      );
    }

    const payload = (body || {}) as {
      address?: unknown;
      sourceUrl?: unknown;
      latitude?: unknown;
      longitude?: unknown;
      locationSource?: unknown;
      locationStatus?: unknown;
    };

    const address = typeof payload.address === "string" ? payload.address.trim() : "";
    if (!address) {
      return NextResponse.json(
        { success: false, error: "Address is required." },
        { status: 400 }
      );
    }

    // Manual pin mode: coordinates present → admin-placed pin (geocoder is
    // NOT called). Both must be present together or neither.
    const hasLat = payload.latitude !== undefined && payload.latitude !== null;
    const hasLng = payload.longitude !== undefined && payload.longitude !== null;
    if (hasLat !== hasLng) {
      return NextResponse.json(
        { success: false, error: "Both latitude and longitude are required for manual coordinates." },
        { status: 400 }
      );
    }
    const manualPin = hasLat && hasLng
      ? {
          latitude: typeof payload.latitude === "number" ? payload.latitude : Number(payload.latitude),
          longitude: typeof payload.longitude === "number" ? payload.longitude : Number(payload.longitude),
        }
      : null;

    const sourceUrl = typeof payload.sourceUrl === "string" ? payload.sourceUrl : null;
    const locationSource = typeof payload.locationSource === "string" ? payload.locationSource : null;
    const locationStatus = typeof payload.locationStatus === "string" ? payload.locationStatus : null;

    const result = await verifyAndStoreAdminLocation(
      id,
      { rawAddress: address, sourceUrl, manualPin, locationSource, locationStatus: locationStatus as any },
      { adminId: admin.id, adminEmail: admin.email }
    );

    if (result.ok) {
      return NextResponse.json({
        success: true,
        data: result.location,
        markerChanged: result.markerChanged,
        message: result.message,
      });
    }

    // Deliberate rejections: 400-class — the admin can edit and retry.
    const status = result.code === "invalid_startup" ? 404 : 422;
    return NextResponse.json(
      { success: false, error: result.message, code: result.code },
      { status }
    );
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to verify startup location");
  }
}
