import { NextRequest, NextResponse, after } from "next/server";
import { crawlPortalJobs } from "@/lib/portal-fetcher/crawler";
import { persistPortalJobs } from "@/lib/portal-jobs-persist";
import { prisma } from "@/lib/prisma";
import crypto from "crypto";

export const dynamic = "force-dynamic";

const CRAWL_INTERVAL_MINUTES = Number(process.env.CRAWL_INTERVAL_MINUTES || "60");
const COOLDOWN_MS = CRAWL_INTERVAL_MINUTES * 60 * 1000;

function isTimingSafeMatch(input: string | null | undefined, expected: string | undefined): boolean {
  if (!expected) return true;
  if (!input) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Hourly Asynchronous Background Job Crawler Cron
 * Scalable Database-First Architecture:
 * Crawls all supported portals (LinkedIn, Wellfound, Indeed, Internshala, Foundit, Naukri, Company Careers)
 * in the background independently, normalizes & deduplicates, and stores in PostgreSQL.
 */
export async function POST(req: NextRequest) {
  return NextResponse.json(
    {
      success: false,
      error: "Cron crawl route is disabled. GitHub Actions is the authoritative portal scheduler."
    },
    { status: 410 }
  );
}

export async function GET(req: NextRequest) {
  return POST(req);
}
