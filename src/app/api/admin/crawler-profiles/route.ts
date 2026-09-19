import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";
import {
  loadCrawlerProfiles,
  saveCrawlerProfiles,
  selectTodaysProfile,
  selectTomorrowsProfile,
  type CrawlerProfile,
  type StoredCrawlerProfiles,
  isStoredCrawlerProfiles,
} from "@/lib/crawler-orchestrator/profiles";

export const dynamic = "force-dynamic";

function isValidProfile(p: unknown): p is CrawlerProfile {
  if (!p || typeof p !== "object") return false;
  const o = p as Record<string, unknown>;
  return (
    typeof o.id === "string" && o.id.length > 0 &&
    typeof o.name === "string" && o.name.length > 0 &&
    Array.isArray(o.keywords) && o.keywords.every((k) => typeof k === "string") &&
    typeof o.location === "string" &&
    typeof o.enabled === "boolean"
  );
}

/**
 * GET /api/admin/crawler-profiles
 * List profiles with current/next-in-rotation markers.
 */
export async function GET() {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const stored = await loadCrawlerProfiles();
    const todays = await selectTodaysProfile().catch(() => null);
    const next = await selectTomorrowsProfile().catch(() => null);

    return NextResponse.json({
      success: true,
      data: {
        profiles: stored.profiles.map((p) => ({
          ...p,
          isCurrent: todays?.profile.id === p.id,
          isNext: next?.id === p.id,
        })),
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to load crawler profiles");
  }
}

/**
 * POST /api/admin/crawler-profiles
 * Save the whole profile registry (create/update/enable/reorder in one call).
 * Body: { profiles: CrawlerProfile[] }
 */
export async function POST(req: NextRequest) {
  try {
    const adminUser = await verifyAdmin();
    if (!adminUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    let body: { profiles?: unknown };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    if (!Array.isArray(body.profiles) || body.profiles.length === 0) {
      return NextResponse.json(
        { success: false, error: "profiles must be a non-empty array" },
        { status: 400 }
      );
    }

    const profiles: CrawlerProfile[] = [];
    const seenIds = new Set<string>();
    for (const raw of body.profiles) {
      if (!isValidProfile(raw)) {
        return NextResponse.json(
          { success: false, error: "Each profile needs id, name, keywords[], location, enabled." },
          { status: 400 }
        );
      }
      if (seenIds.has(raw.id)) {
        return NextResponse.json(
          { success: false, error: `Duplicate profile id: ${raw.id}` },
          { status: 400 }
        );
      }
      seenIds.add(raw.id);
      profiles.push({
        id: raw.id,
        name: raw.name,
        keywords: raw.keywords,
        location: raw.location,
        enabled: raw.enabled,
        ...(Array.isArray((raw as any).playwrightSources) && (raw as any).playwrightSources.length > 0
          ? { playwrightSources: (raw as any).playwrightSources }
          : {}),
        ...(Array.isArray((raw as any).jobspySites) && (raw as any).jobspySites.length > 0
          ? { jobspySites: (raw as any).jobspySites }
          : {}),
      });
    }

    // At least one enabled profile must remain.
    if (!profiles.some((p) => p.enabled)) {
      return NextResponse.json(
        { success: false, error: "At least one profile must be enabled." },
        { status: 400 }
      );
    }

    const existing = await loadCrawlerProfiles();
    const stored: StoredCrawlerProfiles = {
      profiles,
      ...(isStoredCrawlerProfiles(existing) && existing.anchorDayKey ? { anchorDayKey: existing.anchorDayKey } : {}),
    };
    await saveCrawlerProfiles(stored);

    const todays = await selectTodaysProfile().catch(() => null);
    return NextResponse.json({
      success: true,
      data: {
        saved: profiles.length,
        currentProfile: todays?.profile.id ?? null,
      },
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to save crawler profiles");
  }
}
