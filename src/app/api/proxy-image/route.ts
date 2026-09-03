import { NextRequest, NextResponse } from "next/server";
import { generateSafeFallbackSvg, SAFE_SVG_HEADERS } from "@/lib/svg-sanitizer";
import { safeFetchImage } from "@/lib/ssrf";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const imageUrl = searchParams.get("url");
  const company = searchParams.get("company") || "Job";
  const color = searchParams.get("color") || "#6366f1";

  // Helper to return an XSS-safe fallback SVG as status 200
  const getFallbackSvgResponse = () => {
    const svg = generateSafeFallbackSvg(company, color);
    return new NextResponse(svg, {
      status: 200,
      headers: SAFE_SVG_HEADERS,
    });
  };

  if (!imageUrl) {
    return getFallbackSvgResponse();
  }

  try {
    // Fetch image server-side with SSRF protection, manual redirect safety, and size limits
    const result = await safeFetchImage(imageUrl);

    if (!result.success || !result.buffer) {
      return getFallbackSvgResponse();
    }

    return new NextResponse(result.buffer as any, {
      status: 200,
      headers: {
        "Content-Type": result.contentType || "image/png",
        // Cache for 30 days on client, 30 days on CDN
        "Cache-Control": "public, max-age=2592000, s-maxage=2592000, stale-while-revalidate=86400",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  } catch (err: any) {
    return getFallbackSvgResponse();
  }
}
