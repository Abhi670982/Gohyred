import assert from "assert";
import {
  FIELD_ANCHORS as A,
  TEMPLATE_CANVAS,
  PDF_HEIGHT_MM,
  fitFontSize,
  certificateDate,
  isTrustedCandidateName,
  certificateVerificationUrl,
} from "@/lib/skillcheck/certificate-fields";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Certificate field positioning");
console.log("------------------------------------------------------------");

const { width: W, height: H } = TEMPLATE_CANVAS;

// ── 1. Canvas is the master template's intrinsic size (1491×1055, A4 ratio) ──
assert.strictEqual(W, 1491);
assert.strictEqual(H, 1055);
const ratio = W / H;
assert.ok(
  Math.abs(ratio - 297 / 210) < 0.01,
  `template ratio ${ratio.toFixed(4)} must match A4 landscape 1.4143`
);
// PDF height preserves the ratio exactly (no stretching).
const pdfRatio = 297 / PDF_HEIGHT_MM;
assert.ok(Math.abs(pdfRatio - ratio) < 0.005, `PDF ratio ${pdfRatio} must match canvas ratio`);

// ── 2. Every value field sits INSIDE its measured blank region ──
// Blank bands measured from the active template (px):
const BLANKS = {
  name: { top: 367, bottom: 486 },
  skill: { top: 499, bottom: 588 },
  panelValues: { top: 668, bottom: 767 },
  lowerLeft: { top: 767, bottom: 905 },
  qr: { left: 683, right: 805, top: 760, bottom: 873 },
};
const inside = (y: number, b: { top: number; bottom: number }) => y >= b.top && y <= b.bottom;
assert.ok(inside(A.candidateName.y, BLANKS.name), "candidate name in its blank band");
assert.ok(inside(A.skillName.y, BLANKS.skill), "skill name in its blank band");
assert.ok(inside(A.score.y, BLANKS.panelValues), "score inside panel values");
assert.ok(inside(A.level.y, BLANKS.panelValues), "level inside panel values");
assert.ok(inside(A.assessmentDate.y, BLANKS.panelValues), "date inside panel values");
assert.ok(inside(A.certificateId.y, BLANKS.lowerLeft), "certificate id in lower-left");
assert.ok(inside(A.verificationUrl.y, BLANKS.lowerLeft), "verification url in lower-left");

// Panel value anchors align with the measured label centers (x≈401/723/1050)
// and are vertically centered in the value zone 668–730 (center 699) — NOT on
// the panel's bottom border (y=730).
assert.strictEqual(A.score.x, 401);
assert.strictEqual(A.level.x, 723);
assert.strictEqual(A.assessmentDate.x, 1050);
assert.strictEqual(A.score.y, 699);
assert.strictEqual(A.level.y, 699);
assert.strictEqual(A.assessmentDate.y, 699);
assert.ok(A.score.y + A.score.height / 2 < 730, "score value region must end above the panel border");

// ── 3. Certificate ID / URL: value rectangles to the RIGHT of their labels ──
// Measured label extents: ID label x 190–296 (row 788–802), URL label 189–322
// (row 840–854). Values must START after the label and share its row band.
assert.ok(A.certificateId.x >= 296, "ID value starts right of its label");
assert.ok(A.certificateId.x < 620, "ID value inside the measured blank run");
assert.ok(A.verificationUrl.x >= 322, "URL value starts right of its label");
assert.ok(A.verificationUrl.x < 620, "URL value inside the measured blank run");
assert.ok(A.certificateId.y >= 788 && A.certificateId.y <= 802, "ID shares the label row");
assert.ok(A.verificationUrl.y >= 840 && A.verificationUrl.y <= 854, "URL shares the label row");

// Footer verification URL: dedicated value line below the static label
// (label band 977–993; blank line 995–1030).
assert.ok(A.footerVerificationUrl.y >= 995 && A.footerVerificationUrl.y <= 1030);
assert.strictEqual(A.footerVerificationUrl.align, "center");

// ── 3b. Lower-left fields never collide with the QR box ──
const qr = A.qrCode;
assert.strictEqual(qr.x, 688); // inside the artwork's QR box (683–805)
assert.strictEqual(qr.y, 760);
assert.ok(qr.x + qr.size <= BLANKS.qr.right + 2, "QR stays inside its box");
const idRight = A.certificateId.x + A.certificateId.width;
assert.ok(idRight < qr.x - 20, `ID region (${idRight}) must end well before QR (${qr.x})`);

// ── 4. Horizontal centering: name/skill are canvas-centered like the labels ──
assert.strictEqual(A.candidateName.x, 745); // measured label centers ≈ 49.9% of 1491
assert.strictEqual(A.skillName.x, 745);

// ── 4b. Placeholder identity rejection (§11/§15) ──
assert.ok(isTrustedCandidateName("Abhishek Chauhan"));
assert.ok(isTrustedCandidateName("Neha Singh"));
assert.ok(!isTrustedCandidateName("Candidate"), "placeholder must be rejected");
assert.ok(!isTrustedCandidateName("Gohyred Candidate"));
assert.ok(!isTrustedCandidateName("[Candidate Name]"));
assert.ok(!isTrustedCandidateName(""));
assert.ok(!isTrustedCandidateName(undefined));
assert.ok(!isTrustedCandidateName(null));

// Canonical URL is https + public host, never localhost in production.
const u = certificateVerificationUrl("GH-SC-QQAM6N");
assert.ok(u.startsWith("https://"), u);
assert.ok(u.endsWith("/verify/GH-SC-QQAM6N"), u);
assert.ok(!u.includes("localhost"));

// ── 5. Fields don't overlap each other vertically ──
const order: [string, number][] = [
  ["candidate", A.candidateName.y],
  ["skill", A.skillName.y],
  ["panel", A.score.y],
  ["id", A.certificateId.y],
  ["url", A.verificationUrl.y],
];
for (let i = 1; i < order.length; i++) {
  assert.ok(
    order[i][1] > order[i - 1][1],
    `${order[i][0]} must be below ${order[i - 1][0]}`
  );
}

// ── 6. Long-name / long-URL bounded scaling ──
const shortName = fitFontSize("A. Das", A.candidateName);
const midName = fitFontSize("Abhishek Chauhan", A.candidateName);
const longName = fitFontSize(
  "Maximilian Montgomery-Wellingtonshire de la Cruz y Vargas III",
  A.candidateName
);
assert.strictEqual(shortName, A.candidateName.maxFont);
assert.ok(midName <= A.candidateName.maxFont && midName > A.candidateName.minFont);
assert.ok(
  longName >= A.candidateName.minFont && longName < midName,
  "longer names must render smaller but never below minFont"
);

const longUrl = fitFontSize(
  "https://www.gohyred.com/verify/abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  A.verificationUrl
);
assert.ok(
  longUrl >= A.verificationUrl.minFont && longUrl <= A.verificationUrl.maxFont,
  "long URL shrinks within bounds (wrapping handles the rest)"
);

// ── 7. Date formatting stability ──
assert.strictEqual(certificateDate("2026-09-30T10:00:00Z"), "30 September 2026");

// ── 8. Uniform PDF scale sanity ──
assert.ok(PDF_HEIGHT_MM > 209 && PDF_HEIGHT_MM < 211, `PDF height ${PDF_HEIGHT_MM}mm preserves ratio`);
assert.ok(Math.abs(PDF_HEIGHT_MM - 210.15) < 0.5, `PDF height ${PDF_HEIGHT_MM}mm preserves ratio`);

console.log("✅ All certificate positioning tests passed");
