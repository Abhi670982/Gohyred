import { NextRequest, NextResponse } from "next/server";
import { enforceIpRateLimit } from "@/lib/security/rate-limit";
import { isOutreachEnabled } from "@/lib/outreach/config";
import {
  getOutreachContactForCompanyName,
  getOutreachContactForStartup,
} from "@/lib/outreach/contacts";

export const dynamic = "force-dynamic";

/**
 * GET /api/outreach/contact?company=<name>   (or ?startupId=<uuid>)
 *
 * Returns ONE company outreach contact for the "Email" action on a job card.
 *
 * Why this is a server call at all: the e-mail address must never be part of a
 * cached listing payload. Putting it in `/api/jobs` would mean every crawler
 * scrape of the public API harvested every address we hold, for free. Keeping it
 * behind a per-IP budget, returning a single contact, and re-deriving
 * eligibility server-side is what makes the icon honest rather than decorative.
 *
 * The response is marked `private, no-store` so shared caches cannot retain it.
 */
export async function GET(req: NextRequest) {
  try {
    if (!isOutreachEnabled()) {
      return NextResponse.json({ success: true, data: null, reason: "disabled" }, { status: 200 });
    }

    const limited = await enforceIpRateLimit({
      req,
      bucket: "outreach-contact",
      rule: "outreachContactsIp",
      message: "Too many contact lookups. Try again shortly.",
    });
    if (limited) return limited;

    const startupId = req.nextUrl.searchParams.get("startupId");
    const company = req.nextUrl.searchParams.get("company");

    if (!startupId && !company) {
      return NextResponse.json(
        { success: false, error: "startupId or company is required" },
        { status: 400 },
      );
    }

    const contact = startupId
      ? await getOutreachContactForStartup(startupId)
      : await getOutreachContactForCompanyName(company);

    const resp = NextResponse.json({ success: true, data: contact });
    resp.headers.set("Cache-Control", "private, no-store");
    return resp;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to resolve contact";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
