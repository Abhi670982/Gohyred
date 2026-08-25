import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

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
  "/api/jobs(.*)",
  "/api/portal-jobs(.*)",
  "/api/proxy-image(.*)",
  "/api/announcement(.*)",
  "/api/suggestions(.*)",
  "/api/pro-waitlist(.*)",
  "/api/map(.*)",
  "/startup-radar(.*)",
  "/pricing(.*)",
]);

const isProtectedRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/applications(.*)",
  "/profile(.*)",
  "/settings(.*)",
  "/onboarding(.*)",
  "/saved-jobs(.*)",
  "/admin(.*)",
  "/test-upload(.*)",
  "/jobs/saved(.*)",
  "/resume(.*)",
]);

const allowedOrigins = [
  process.env.NEXT_PUBLIC_APP_URL,
  "http://localhost:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3000",
].filter(Boolean) as string[];

export default clerkMiddleware(async (auth, request) => {
  const origin = request.headers.get("origin");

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

  if (origin) {
    const isAllowed = allowedOrigins.some((ao) => origin.startsWith(ao));
    if (isAllowed) {
      response.headers.set("Access-Control-Allow-Origin", origin);
    }
  }

  return response;
});

export const config = {
  matcher: [
    "/((?!_next|sitemap\\.xml|robots\\.txt|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
