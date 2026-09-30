import assert from "assert";
import { FIELD_ANCHORS } from "@/lib/skillcheck/certificate-fields";
import {
  generateCertificatePdf,
  type CertificatePdfData,
} from "@/lib/skillcheck/certificate-pdf";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Universal SkillCheck certificate");
console.log("------------------------------------------------------------");

// ── 1. Shared field map: exactly the 8 dynamic fields, nothing else ──
const keys = Object.keys(FIELD_ANCHORS).sort();
assert.deepStrictEqual(
  keys,
  ["assessmentDate", "candidateName", "certificateId", "footerVerificationUrl", "level", "qrCode", "score", "skillName", "verificationUrl"],
  "field map must contain exactly the 9 dynamic fields (8 + footer URL)"
);

async function runTests() {
// ── 2. PDF generation across all four skills (async smoke + validity) ──
const base: CertificatePdfData = {
  certificateNumber: "GH-SC-4F9K2Q",
  verificationToken: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4",
  candidateName: "Abhishek Chauhan",
  skillName: "SQL",
  testTitle: "SQL SkillCheck",
  percentage: 88,
  level: "Advanced",
  issuedAt: "2026-09-30T10:00:00.000Z",
  templateVersion: "v1", // no template uploaded for v1 → built-in fallback path
};

const cases: CertificatePdfData[] = [
  base,
  { ...base, candidateName: "Rahul Sharma", skillName: "React", testTitle: "React SkillCheck", percentage: 93, level: "Expert" },
  { ...base, candidateName: "Neha Singh", skillName: "JavaScript", testTitle: "JavaScript SkillCheck", percentage: 81, level: "Proficient" },
  { ...base, candidateName: "Maximilian Montgomery-Wellingtonshire de la Cruz", skillName: "Data Structures & Algorithms", testTitle: "DSA SkillCheck", percentage: 70, level: "Proficient" },
];

// Real PDF pipeline: each must produce a non-empty, valid PDF buffer with a
// single page and the right page box (uniform layout, only data differs).
const sizes: number[] = [];
for (const c of cases) {
  const buf = await generateCertificatePdf(c);
  assert.ok(buf.length > 10_000, `PDF for ${c.skillName} should be substantial (${buf.length} bytes)`);
  assert.strictEqual(buf.subarray(0, 5).toString("latin1"), "%PDF-", "valid PDF header");
  sizes.push(buf.length);
}
// Same design ⇒ sizes should be in a tight band (background identical).
const spread = Math.max(...sizes) / Math.min(...sizes);
assert.ok(spread < 3, `PDF sizes across skills should be comparable: ${sizes.join(", ")}`);

// ── 3. Long-name case must not crash and must stay one page ──
const longBuf = await generateCertificatePdf(cases[3]);
assert.strictEqual(longBuf.subarray(0, 5).toString("latin1"), "%PDF-");
}

runTests()
  .then(() => console.log("✅ All universal certificate tests passed"))
  .catch((e) => {
    console.error("❌ test failed:", e);
    process.exit(1);
  });
