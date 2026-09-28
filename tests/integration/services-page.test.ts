/**
 * Services page + CMS tests (dependency-free, no DB required).
 *
 * Verifies the /services feature end-to-end at the source level:
 *
 *   1.  /services page exists and renders (route + composition)
 *   2.  Services is publicly accessible (no auth gates on the page)
 *   3.  Services is NOT added to global navigation (navbar/footer/sidebar)
 *   4.  Projects Delivered comes from Services settings (not hardcoded)
 *   5.  Client Feedback number comes from Services settings (not hardcoded)
 *   6.  Team Members stat uses the existing TeamMember source (no duplicate)
 *   7/8. Team data flows through the shared AboutTeamMember query + card
 *   9/10. Public projects query filters isPublished + bounded take
 *   11.  Project ordering by sortOrder
 *   12/13. Public testimonials query filters isPublished + bounded take
 *   14/15. All admin mutations are MFA-guarded server-side (no unguarded verbs)
 *   16.  Empty states exist for Our Work / Client Feedback
 *   17.  No COUNT/aggregate queries in the Services data layer
 *   18.  No unbounded public queries (fixed take limits)
 *   19.  Existing About → Meet Our Team behavior intact (shared component)
 *   20.  /services excluded from the app shell wrapper (standalone page)
 *   21.  Prisma schema declares the 3 Services models with correct indexes
 *   22.  Targeted cache invalidation only (no global flush)
 *
 * Run: npm test (picked up automatically by tests/run-tests.ts)
 */

import fs from "fs";
import path from "path";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function readProjectFile(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
}

async function run() {
  console.log("=== Services Page + CMS Tests ===\n");

  const page = readProjectFile("src/app/services/page.tsx");
  const sectionsStatic = readProjectFile("src/app/services/sections-static.tsx");
  const sectionsDynamic = readProjectFile("src/app/services/sections-dynamic.tsx");
  const servicesLib = readProjectFile("src/lib/services.ts");
  const validationLib = readProjectFile("src/lib/services-validation.ts");
  const teamCard = readProjectFile("src/components/team/team-member-card.tsx");
  const aboutTeamSection = readProjectFile("src/app/about/team-section.tsx");
  const aboutTeamLib = readProjectFile("src/lib/about-team.ts");
  const schema = readProjectFile("prisma/schema.prisma");
  const navbar = readProjectFile("src/components/navbar.tsx");
  const footer = readProjectFile("src/components/footer.tsx");
  const sidebar = readProjectFile("src/components/sidebar.tsx");
  const layoutWrapper = readProjectFile("src/components/layout-wrapper.tsx");

  // ── 1. /services page exists and renders all approved sections ───────────
  console.log("[1] /services route exists with approved section order...");
  assert(fs.existsSync(path.join(process.cwd(), "src/app/services/page.tsx")), "src/app/services/page.tsx must exist");
  assert(page.includes("<ServicesHeader />"), "page must render the header");
  assert(page.includes("<ServicesHero />"), "page must render the hero");
  assert(page.includes("<ServicesStatsBand"), "page must render the stats band");
  assert(page.includes("<ServicesOffered />"), "page must render Our Services");
  assert(page.includes("<ServicesProcess />"), "page must render Our Process");
  assert(page.includes("<OurWork />"), "page must render Our Work");
  assert(page.includes("<ServicesTeam />"), "page must render Our Team");
  assert(page.includes("<ClientFeedback />"), "page must render Client Feedback");
  assert(page.includes("<ServicesFinalCta />"), "page must render the final CTA");
  console.log("✓ /services route + full section composition\n");

  // ── 2. Publicly accessible (no login/admin gates on the page itself) ─────
  console.log("[2] Services page is publicly accessible...");
  assert(!page.includes("requireAdminWithMfa"), "public page must not call admin auth");
  assert(!page.includes("verifyAdmin"), "public page must not call verifyAdmin");
  assert(!page.includes("currentUser"), "public page must not require a Clerk user");
  assert(!page.includes("redirect("), "public page must not gate/redirect visitors");
  const proxy = readProjectFile("src/proxy.ts");
  assert(
    /isPublicRoute\s*=\s*createRouteMatcher\(\[[\s\S]*?"\/services"/.test(proxy),
    "middleware must declare /services as a public route"
  );
  assert(
    !/isProtectedRoute\s*=\s*createRouteMatcher\(\[[\s\S]*?"\/services"/.test(proxy),
    "middleware must NOT treat /services as protected"
  );
  console.log("✓ No auth gates on /services — direct public access (page + middleware)\n");

  // ── 3. NOT added to global navigation ────────────────────────────────────
  console.log("[3] Services is NOT in global navigation...");
  assert(!/['"`]\/services['"`]/.test(navbar), "navbar must NOT link to /services");
  assert(!/['"`]\/services['"`]/.test(footer), "footer must NOT link to /services");
  assert(!/['"`]\/services['"`]/.test(sidebar), "sidebar must NOT link to /services");
  // The admin-console Services link is the ONLY allowed navigation entry.
  const adminLayout = readProjectFile("src/components/admin/AdminLayoutClient.tsx");
  assert(
    adminLayout.includes('href: "/admin-console/services"'),
    "admin sidebar must expose the Services CMS"
  );
  console.log("✓ No public navigation entry points (admin-console link only)\n");

  // ── 4/5. Stats come from Services settings, not hardcoded ────────────────
  console.log("[4/5] Stats read from ServicesSettings...");
  assert(servicesLib.includes('prisma.servicesSettings.findUnique'), "stats must read servicesSettings");
  assert(servicesLib.includes("projectsDelivered"), "stats must expose projectsDelivered");
  assert(servicesLib.includes("clientFeedback"), "stats must expose clientFeedback");
  assert(
    !sectionsStatic.includes("Projects Delivered: '") && !/value:\s*['"`]\d/.test(sectionsStatic),
    "stats values must not be hardcoded in the static sections"
  );
  console.log("✓ Projects Delivered + Client Feedback come from ServicesSettings\n");

  // ── 6. Team Members stat derives from the existing team source ───────────
  console.log("[6] Team Members stat uses existing TeamMember source...");
  assert(
    servicesLib.includes("getPublicTeamMembers"),
    "services lib must reuse the existing cached team query"
  );
  assert(
    !servicesLib.includes("aboutTeamMember.count") && !servicesLib.includes("prisma.aboutTeamMember"),
    "services lib must NOT query team data directly (no second team source)"
  );
  assert(
    !schema.includes("model ServicesTeamMember"),
    "schema must NOT declare a duplicate team table"
  );
  console.log("✓ Team stat derived via getPublicTeamMembers — single source of truth\n");

  // ── 7/8. Team data flows through the shared component ────────────────────
  console.log("[7/8] Team cards are shared between About and Services...");
  assert(
    aboutTeamSection.includes("@/components/team/team-member-card"),
    "About team section must use the shared TeamMemberCard"
  );
  assert(
    sectionsDynamic.includes("@/components/team/team-member-card"),
    "Services team section must use the shared TeamMemberCard"
  );
  assert(
    sectionsDynamic.includes("getPublicTeamMembers"),
    "Services team section must read the existing team data source"
  );
  assert(
    aboutTeamLib.includes('tags: ["about-team"]'),
    "existing cached team query contract must remain intact"
  );
  console.log("✓ Admin team edits propagate to both pages through one component\n");

  // ── 9/10/11. Projects: published-only, bounded, ordered ──────────────────
  console.log("[9/10/11] Public projects query contract...");
  assert(
    servicesLib.includes("where: { isPublished: true }"),
    "public projects query must filter isPublished"
  );
  assert(
    servicesLib.includes(`take: SERVICES_PUBLIC_PROJECT_LIMIT`),
    "public projects query must be bounded by a fixed take"
  );
  assert(
    servicesLib.includes('orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }]'),
    "public projects must be ordered by sortOrder"
  );
  assert(
    /export const SERVICES_PUBLIC_PROJECT_LIMIT = \d+;/.test(servicesLib),
    "project limit must be an explicit constant"
  );
  console.log("✓ Published-only, sortOrder-ordered, bounded project reads\n");

  // ── 12/13. Testimonials: published-only, bounded, ordered ────────────────
  console.log("[12/13] Public testimonials query contract...");
  assert(
    servicesLib.includes("getPublicServicesTestimonials"),
    "testimonials query must exist"
  );
  const testimonialsFn = servicesLib.slice(
    servicesLib.indexOf("getPublicServicesTestimonials"),
    servicesLib.indexOf("revalidateServicesCache")
  );
  assert(
    testimonialsFn.includes("where: { isPublished: true }"),
    "public testimonials query must filter isPublished"
  );
  assert(
    testimonialsFn.includes(`take: SERVICES_PUBLIC_TESTIMONIAL_LIMIT`),
    "public testimonials query must be bounded by a fixed take"
  );
  assert(
    testimonialsFn.includes('orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }]'),
    "public testimonials must be ordered by sortOrder"
  );
  console.log("✓ Published-only, sortOrder-ordered, bounded testimonial reads\n");

  // ── 14/15. Admin mutations are authorization-guarded server-side ─────────
  console.log("[14/15] Admin Services APIs are MFA-guarded...");
  const adminApiFiles = [
    "src/app/api/admin/services/settings/route.ts",
    "src/app/api/admin/services/projects/route.ts",
    "src/app/api/admin/services/projects/[id]/route.ts",
    "src/app/api/admin/services/projects/upload-image/route.ts",
    "src/app/api/admin/services/testimonials/route.ts",
    "src/app/api/admin/services/testimonials/[id]/route.ts",
  ];
  for (const file of adminApiFiles) {
    const content = readProjectFile(file);
    assert(content.includes("requireAdminWithMfa("), `${file} must be MFA-guarded`);
    assert(content.includes("safeErrorResponse"), `${file} must sanitize errors via safeErrorResponse`);

    // Every exported HTTP verb must be guarded — either directly, or by being
    // a pure delegation to a shared handler that is guarded (e.g. PUT → PATCH's
    // updateProject, mirroring the existing about-team API pattern).
    const blocks = content.split(/(?=export async function )/).filter((b) =>
      b.startsWith("export async function ")
    );
    assert(blocks.length > 0, `${file} must export handlers`);
    // A guarded shared handler ("async function updateX") satisfies the
    // delegation verbs that forward to it.
    const sharedHandlerIsGuarded = /async function update\w+[\s\S]*?requireAdminWithMfa\(/.test(content);
    for (const block of blocks) {
      const verb = block.match(/export async function (\w+)/)?.[1] ?? "?";
      const directlyGuarded = block.includes("requireAdminWithMfa(");
      const delegatesToGuardedShared =
        /return update\w+\(/.test(block) && sharedHandlerIsGuarded;
      assert(
        directlyGuarded || delegatesToGuardedShared,
        `${file}: ${verb} handler must be protected by requireAdminWithMfa`
      );
    }
  }
  console.log(`✓ All ${adminApiFiles.length} admin endpoints guarded server-side\n`);

  // ── 16. Empty states ─────────────────────────────────────────────────────
  console.log("[16] Empty states for dynamic sections...");
  assert(
    sectionsDynamic.includes("No projects published yet."),
    "Our Work must have its designed empty state"
  );
  assert(
    sectionsDynamic.includes("No client feedback available yet."),
    "Client Feedback must have its designed empty state"
  );
  console.log("✓ Graceful empty states (no fake content)\n");

  // ── 17. No COUNT/aggregation queries ─────────────────────────────────────
  console.log("[17] No aggregation queries in Services data layer...");
  assert(
    !/\.count\(|aggregate\(|groupBy\(/.test(servicesLib),
    "services lib must not run COUNT/aggregate/groupBy"
  );
  console.log("✓ Team stat derived in-memory from cached team list — no COUNT(*)\n");

  // ── 18. No unbounded public queries ──────────────────────────────────────
  console.log("[18] All Services queries are bounded...");
  const publicFns = servicesLib.slice(
    servicesLib.indexOf("getServicesStats"),
    servicesLib.indexOf("revalidateServicesCache")
  );
  const findManyCount = (publicFns.match(/findMany/g) ?? []).length;
  assert(findManyCount === 2, `expected exactly 2 bounded findMany calls, found ${findManyCount}`);
  assert(
    (publicFns.match(/take: SERVICES_PUBLIC/g) ?? []).length === 2,
    "both public findMany calls must take a bounded limit"
  );
  console.log("✓ Fixed-take queries only (projects + testimonials)\n");

  // ── 19. About → Meet Our Team behavior intact ────────────────────────────
  console.log("[19] About team section behavior preserved...");
  assert(
    aboutTeamSection.includes('aria-label="Meet the team"'),
    "About section must keep its structure/labels"
  );
  assert(
    aboutTeamSection.includes("Meet the Team"),
    "About section must keep its heading"
  );
  assert(
    aboutTeamSection.includes("getPublicTeamMembers"),
    "About section must keep its data source"
  );
  assert(
    teamCard.includes("member.name.charAt(0).toUpperCase()"),
    "shared card must keep the avatar-initial fallback"
  );
  console.log("✓ Shared card extraction preserves About behavior\n");

  // ── 20. /services excluded from the app shell wrapper ────────────────────
  console.log("[20] /services renders standalone (no site navbar/sidebar)...");
  assert(
    layoutWrapper.includes("'/services'"),
    "layout-wrapper must exclude /services from the app shell"
  );
  console.log("✓ Standalone page shell confirmed\n");

  // ── 21. Prisma schema declares the Services models ───────────────────────
  console.log("[21] Prisma schema Services models...");
  assert(schema.includes("model ServicesSettings"), "ServicesSettings model must exist");
  assert(schema.includes("model ServicesProject"), "ServicesProject model must exist");
  assert(schema.includes("model ServicesTestimonial"), "ServicesTestimonial model must exist");
  assert(
    schema.includes('@@index([isPublished, sortOrder])'),
    "public query indexes must exist on project/testimonial tables"
  );
  const migrationPath = "prisma/migrations/20260927100000_add_services_cms/migration.sql";
  const migration = readProjectFile(migrationPath);
  assert(
    migration.includes('CREATE TABLE "services_projects"') &&
      migration.includes('CREATE TABLE "services_testimonials"') &&
      migration.includes('CREATE TABLE "services_settings"'),
    "migration must create the three Services tables"
  );
  console.log("✓ Schema + migration present with query-shaped indexes\n");

  // ── 22. Targeted cache invalidation ──────────────────────────────────────
  console.log("[22] Cache invalidation is targeted...");
  assert(
    servicesLib.includes('revalidateTag("services-cms"'),
    "invalidation must use the services-cms tag only"
  );
  assert(
    !/revalidatePath\(/.test(servicesLib),
    "no revalidatePath calls allowed in the services lib (tag-scoped only)"
  );
  assert(
    !/revalidatePath\(["']\/["']\)/.test(servicesLib),
    "must never invalidate unrelated routes"
  );
  console.log("✓ Tag-scoped invalidation only — no global flush\n");

  // ── Validation coverage ──────────────────────────────────────────────────
  console.log("[extra] Validation coverage...");
  assert(
    validationLib.includes("validateServicesStatNumber") &&
      validationLib.includes("validateServicesUrl") &&
      validationLib.includes("validateServicesTechnologies") &&
      validationLib.includes("validateServicesSortOrder"),
    "validation helpers must cover numbers, URLs, technologies, ordering"
  );
  const projectRoute = readProjectFile("src/app/api/admin/services/projects/route.ts");
  assert(
    projectRoute.includes("validateServicesUrl(body.projectUrl)") &&
      projectRoute.includes("validateServicesUrl(body.imageUrl)"),
    "project URLs and image URLs must be validated server-side"
  );
  console.log("✓ Numbers, URLs, tags, ordering validated server-side\n");

  console.log("=== All Services tests passed ===");
}

export default run;

// Allow direct execution: npx tsx tests/integration/services-page.test.ts
if (process.argv[1] && process.argv[1].includes("services-page.test")) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
