import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { getTrustedClientIp } from "@/lib/security/client-ip";

// ── PRODUCTION CONTAINMENT: Block common bot/scanner paths ──────────────
// These paths are targeted by automated scanners and waste Vercel function
// invocations on 404 processing. Blocking them at the proxy saves edge compute.
const BLOCKED_PATHS = new Set([
  "/wp-admin",
  "/wp-admin/install.php",
  "/wp-login.php",
  "/xmlrpc.php",
  "/.env",
  "/.env.local",
  "/.env.production",
  "/config.json",
  "/composer.json",
  "/debug/default/view",
  "/elmah.axd",
  "/.git/config",
  "/.git/HEAD",
  "/.gitignore",
  "/vendor/phpunit",
  "/vendor/composer",
]);
const BLOCKED_PREFIXES = ["/wp-admin/", "/wp-content/", "/wp-includes/"];

const isPublicRoute = createRouteMatcher([
  "/",
  "/about",
  "/company",
  "/privacy-policy",
  "/terms-of-service",
  "/refund-policy",
  "/cookie-policy",
  "/gdpr-compliance",
  "/gdpr-compliance(.*)",
  "/contact",
  "/api/contact(.*)",
  "/api/announcement(.*)",
  "/api/feedback-config(.*)",
  "/jobs",
  "/jobs/(.*)",
  "/about-us(.*)",
  "/privacy-policy(.*)",
  "/terms-of-service(.*)",
  "/cookie-policy(.*)",
  "/refund-policy(.*)",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/auth/signin(.*)",
  "/auth/signup(.*)",
  "/auth/forgot-password(.*)",
  "/sso-callback(.*)",
  "/api/webhooks(.*)",
  "/api/join-the-team(.*)",
  "/api/team-applications(.*)",
  "/api/jobs(.*)",
  "/api/portal-jobs(.*)",
  "/api/govt-jobs(.*)",
  "/api/proxy-image(.*)",
  "/api/announcement(.*)",
  "/api/suggestions(.*)",
  "/api/pro-waitlist(.*)",
  "/api/map(.*)",
  "/api/advertising/active(.*)",
  "/startup-radar(.*)",
  "/pricing(.*)",
  // Pre-authentication security gates. These run BEFORE a session exists by
  // design (signup throttling, disposable screening, CAPTCHA challenge, email
  // dispatch throttling). They are rate-limited and audited, and they return
  // only non-identifying verdicts.
  "/api/security/signup-gate(.*)",
  "/api/security/auth-throttle(.*)",
  "/api/security/email-dispatch-gate(.*)",
  "/api/security/auth-event(.*)",
  "/api/security/captcha-config(.*)",
  // Standalone Gohyred Services page — public, direct-visit only.
  "/services",
]);

const isProtectedRoute = createRouteMatcher([
  "/applications(.*)",
  "/profile(.*)",
  "/settings(.*)",
  "/onboarding(.*)",
  "/saved-jobs(.*)",
  // Canonical admin UI namespace + the MFA challenge pages.
  // NOTE: bare "/admin" is intentionally NOT protected: it has no route and
  // falls through to a hard 404 (never redirects to MFA, never leaks that an
  // admin area exists). Authorization happens in admin-console/layout.tsx and
  // the /api/admin/* route handlers — never in this edge layer.
  "/admin-console(.*)",
  "/admin-mfa(.*)",
  "/test-upload(.*)",
  "/jobs/saved(.*)",
  "/resume/analyzer(.*)",
]);

const allowedOrigins = [
  process.env.NEXT_PUBLIC_APP_URL,
  "http://localhost:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3000",
].filter(Boolean) as string[];

export default clerkMiddleware(async (auth, request) => {
  // ── PRODUCTION CONTAINMENT: Block bot/scanner paths early ──────────
  const pathname = request.nextUrl.pathname;
  if (BLOCKED_PATHS.has(pathname)) {
    return new NextResponse(null, { status: 404 });
  }
  for (const prefix of BLOCKED_PREFIXES) {
    if (pathname.startsWith(prefix)) {
      return new NextResponse(null, { status: 404 });
    }
  }

  const origin = request.headers.get("origin");

  // ── CSRF: reject state-changing requests from untrusted origins ──────────
  // This runs BEFORE authentication so a cross-site request never reaches a
  // handler with an ambient cookie. CORS headers alone do not provide this.
  const csrfFailure = assertTrustedOrigin(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  // Handle CORS preflight & origin check
  if (request.method === "OPTIONS") {
    const isAllowed = !origin || allowedOrigins.some((ao) => origin.startsWith(ao));
    const response = new NextResponse(null, { status: 204 });
    if (isAllowed && origin) {
      response.headers.set("Access-Control-Allow-Origin", origin);
    }
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS"
    );
    response.headers.set(
      "Access-Control-Allow-Headers",
      "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization"
    );
    return response;
  }

  if (isProtectedRoute(request)) {
    await auth.protect();
  } else if (request.nextUrl.pathname.startsWith('/api/') && !isPublicRoute(request)) {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Please sign in or create an account to continue.', code: 'AUTHENTICATION_REQUIRED' },
        { status: 401 }
      );
    }
  }

  const response = NextResponse.next();

  // Never leak the internal identity of a caller to a cross-origin reader.
  response.headers.set("X-Request-Source", "app");

  if (origin) {
    const isAllowed = allowedOrigins.some((ao) => origin.startsWith(ao));
    if (isAllowed) {
      response.headers.set("Access-Control-Allow-Origin", origin);
    }
  }

  // Expose the trusted client IP for observability hooks that need it.
  if (process.env.SECURITY_DEBUG_HEADERS === "true") {
    response.headers.set("X-Debug-Client-Ip", getTrustedClientIp(request));
  }

  return response;
});

export const config = {
  matcher: [
    "/((?!_next|sitemap\\.xml|robots\\.txt|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
