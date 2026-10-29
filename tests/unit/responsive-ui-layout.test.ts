/**
 * responsive-ui-layout.test.ts
 *
 * Contract and layout tests for Phase 5 (Mobile Navbar Sign In) and Phase 6 (Desktop Job Portals Alignment).
 * Ensures responsive constraints, layout classes, and provider mappings are preserved without regression.
 */

import fs from "fs";
import path from "path";

let passed = 0;
const failures: string[] = [];

function assert(condition: boolean, message: string) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${message}`);
  } else {
    failures.push(message);
    console.error(`  ✗ FAIL: ${message}`);
  }
}

function readComponent(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), "src", "components", rel), "utf-8");
}

function runTests() {
  console.log("=== Responsive UI & Layout Regression Tests ===\n");

  // ─────────────────────────────────────────────────────────────────────────
  // Phase 5: Mobile Navbar Sign In Layout
  // ─────────────────────────────────────────────────────────────────────────
  console.log("[Phase 5] Mobile Header & Sign In Button Layout...");
  const mobileHeader = readComponent("mobile-header.tsx");

  assert(
    mobileHeader.includes("grid-cols-[auto_1fr_auto]"),
    "Mobile header uses auto-1fr-auto grid to prevent right-cluster overflow"
  );
  assert(
    !mobileHeader.includes("grid-cols-[1fr_auto_1fr]"),
    "Old equal-flank grid-cols-[1fr_auto_1fr] is removed"
  );
  assert(
    mobileHeader.includes("pt-[env(safe-area-inset-top,0px)]"),
    "Header respects safe-area-inset-top for notched devices"
  );
  assert(
    mobileHeader.includes("justify-self-center min-w-0 overflow-hidden"),
    "Logo link is centered in the flexible column with overflow protection"
  );
  assert(
    mobileHeader.includes("inline-flex flex-shrink-0 items-center h-10 px-3 rounded-xl"),
    "Sign In button has non-shrinkable 40px touch target with proper padding"
  );
  assert(
    mobileHeader.includes("flex items-center justify-end gap-0.5 sm:gap-1 flex-shrink-0"),
    "Right cluster (theme toggle + auth) is non-shrinkable to prevent clipping"
  );
  assert(
    mobileHeader.includes("href=\"/sign-in\""),
    "Sign In links to canonical /sign-in"
  );
  assert(
    mobileHeader.includes("<ProfileMenu />"),
    "Signed-in state renders ProfileMenu cleanly"
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Phase 6: Desktop Job Portals Layout & Alignment
  // ─────────────────────────────────────────────────────────────────────────
  console.log("\n[Phase 6] Desktop Job Portals Layout & Controls...");
  const jobPortals = readComponent("job-portals-section.tsx");

  assert(
    !jobPortals.includes("chipExpanded"),
    "No chipExpanded state or toggle logic remains"
  );
  assert(
    !jobPortals.includes("VISIBLE_PORTAL_CHIP_COUNT"),
    "No artificial 4-chip visible limit remains"
  );
  assert(
    !jobPortals.includes("remainingPortalCount"),
    "No remaining portal count or +N badge calculation remains"
  );
  assert(
    !jobPortals.includes("+{remainingPortalCount}"),
    "No +N button is rendered in the portal chip list"
  );
  assert(
    jobPortals.includes("lg:flex-wrap lg:pb-0"),
    "Portal container enables flex-wrap on desktop (lg) for natural horizontal alignment"
  );
  assert(
    jobPortals.includes("PORTAL_TABS.map("),
    "All portal tabs from PORTAL_TABS are mapped directly into the UI"
  );
  assert(
    jobPortals.includes("SourceLogo source={tab.id}"),
    "Each portal chip renders its official SourceLogo"
  );
  assert(
    jobPortals.includes("className=\"lg:hidden absolute right-0 top-0"),
    "Mobile scroll affordance arrow is strictly hidden on desktop (lg:hidden)"
  );

  // ─────────────────────────────────────────────────────────────────────────
  // Results summary
  // ─────────────────────────────────────────────────────────────────────────
  console.log("\n------------------------------------------------------------");
  console.log(`Passed: ${passed}/${passed + failures.length} assertions.`);
  if (failures.length > 0) {
    console.error("FAILURES:\n" + failures.join("\n"));
    process.exit(1);
  }
  console.log("✅ ALL RESPONSIVE UI REGRESSION TESTS PASSED CLEANLY!");
}

runTests();
