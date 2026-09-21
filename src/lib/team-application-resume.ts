import { createHmac, timingSafeEqual } from "crypto";

const PDF_MIME = "application/pdf";
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const RESUME_ACCESS_SECONDS = 7 * 24 * 60 * 60;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function tokenSecret(): string {
  const configured = process.env.TEAM_APPLICATION_TOKEN_SECRET?.trim();
  if (configured) return configured;
  const cloudinarySecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (cloudinarySecret) return cloudinarySecret;
  throw new Error("TEAM_APPLICATION_TOKEN_SECRET is not configured");
}

export function isValidApplicationId(id: string): boolean {
  return UUID_RE.test(id);
}

export function slugifyFullName(fullName: string): string {
  const slug = String(fullName || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "resume";
}

export function resumeFileExtension(fileName: string | null | undefined, fallback = "pdf"): string {
  const ext = String(fileName || "").split(".").pop()?.toLowerCase() || "";
  return ext === "pdf" || ext === "docx" ? ext : fallback;
}

export function resumeDisposition({
  mode,
  fullName,
  originalFileName,
}: {
  mode: "view" | "download";
  fullName: string;
  originalFileName: string | null;
}): { contentDisposition: string; contentType: string } {
  const extension = resumeFileExtension(originalFileName);
  const isPdf = extension === "pdf";
  const contentType = isPdf ? PDF_MIME : extension === "docx" ? DOCX_MIME : "application/octet-stream";
  if (mode === "view" && isPdf) {
    return { contentDisposition: "inline", contentType };
  }
  const fileName = `${slugifyFullName(fullName)}-resume.${extension}`;
  const escaped = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return { contentDisposition: `attachment; filename="${escaped}"`, contentType };
}

export function createResumeAccessToken(applicationId: string, now = Date.now(), secret = tokenSecret()): { token: string; expiresAt: string } {
  const expiresAt = String(Math.floor(now / 1000) + RESUME_ACCESS_SECONDS);
  const digest = createHmac("sha256", secret).update(`${applicationId}.${expiresAt}`).digest("hex");
  return { token: `${expiresAt}.${digest}`, expiresAt };
}

export function verifyResumeAccessToken(applicationId: string, token: string, now = Date.now(), secret = tokenSecret()): boolean {
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0) return false;
  const expiresAt = token.slice(0, dotIndex);
  const provided = token.slice(dotIndex + 1);
  if (!/^\d{10,11}$/.test(expiresAt)) return false;
  const seconds = Number(expiresAt);
  const nowSeconds = Math.floor(now / 1000);
  if (!Number.isSafeInteger(seconds) || seconds > nowSeconds + RESUME_ACCESS_SECONDS * 2) return false;
  if (seconds <= nowSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${applicationId}.${expiresAt}`).digest("hex");
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return providedBuffer.length === expectedBuffer.length && timingSafeEqual(providedBuffer, expectedBuffer);
}

export function buildResumeAccessUrl(applicationId: string, siteUrl: string): string {
  const { token } = createResumeAccessToken(applicationId);
  return `${siteUrl.replace(/\/$/, "")}/api/team-applications/${applicationId}/resume?token=${encodeURIComponent(token)}`;
}

export async function streamResumeResponse({
  resumeUrl,
  mode,
  fullName,
  originalFileName,
}: {
  resumeUrl: string;
  mode: "view" | "download";
  fullName: string;
  originalFileName: string | null;
}): Promise<Response> {
  const { contentDisposition, contentType } = resumeDisposition({ mode, fullName, originalFileName });
  const remote = await fetch(resumeUrl, { cache: "no-store" });
  if (!remote.ok) {
    return Response.json({ success: false, error: "Resume could not be loaded" }, { status: 502 });
  }
  const upstreamLength = remote.headers.get("content-length");
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Disposition": contentDisposition,
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
  };
  if (upstreamLength) headers["Content-Length"] = upstreamLength;
  if (!remote.body) {
    return Response.json({ success: false, error: "Resume could not be loaded" }, { status: 502 });
  }
  return new Response(remote.body, { status: 200, headers });
}