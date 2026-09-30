import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";

/** GET /api/skillcheck/qr?url=... — small QR data URL for on-screen display. */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const url = searchParams.get("url");
  if (!url || url.length > 500 || !/^https?:\/\//.test(url))
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  try {
    const dataUrl = await QRCode.toDataURL(url, {
      margin: 0,
      width: 220,
      color: { dark: "#0f172a", light: "#ffffff" },
    });
    return NextResponse.json({ dataUrl });
  } catch {
    return NextResponse.json({ error: "QR generation failed" }, { status: 500 });
  }
}
