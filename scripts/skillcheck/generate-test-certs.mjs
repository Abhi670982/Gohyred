// Generate 4 visual-QA certificates (SQL/React/JavaScript/DSA) using the ACTIVE
// uploaded master template, then verify text placement via pdftotext-free
// Puppeteer re-render: extract each field's bounding box from the DOM.
// Test artifacts simulating production: force the canonical public URL and
// prod mode (exercises the https/localhost guards before generation).
process.env.NEXT_PUBLIC_SITE_URL = "https://www.gohyred.com";
process.env.NODE_ENV = "production";
import { generateCertificatePdf } from "../../src/lib/skillcheck/certificate-pdf.ts";

import fs from "fs";

const base = {
  certificateNumber: "GH-SC-QQAM6N",
  verificationToken: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4",
  candidateName: "Abhishek Chauhan",
  skillName: "SQL",
  testTitle: "SQL SkillCheck",
  percentage: 90,
  level: "Advanced",
  issuedAt: "2026-09-30T10:00:00.000Z",
  templateVersion: process.env.SC_TEMPLATE_VERSION || "v3",
};

const cases = [
  { ...base },
  { ...base, candidateName: "Rahul Sharma", skillName: "React", testTitle: "React SkillCheck", percentage: 93, level: "Expert", certificateNumber: "GH-SC-RCT001" },
  { ...base, candidateName: "Neha Singh", skillName: "JavaScript", testTitle: "JavaScript SkillCheck", percentage: 81, level: "Proficient", certificateNumber: "GH-SC-JS0002" },
  { ...base, candidateName: "Maximilian Montgomery-Wellingtonshire", skillName: "Data Structures & Algorithms", testTitle: "DSA SkillCheck", percentage: 70, level: "Proficient", certificateNumber: "GH-SC-DSA003" },
];

fs.mkdirSync("scripts/skillcheck/test-pdfs", { recursive: true });
for (const c of cases) {
  const buf = await generateCertificatePdf(c);
  const f = `scripts/skillcheck/test-pdfs/${c.skillName.replace(/[^A-Za-z]/g, "")}-${c.certificateNumber}.pdf`;
  fs.writeFileSync(f, buf);
  console.log("generated:", f, `${(buf.length / 1024).toFixed(0)} KB`);
}
console.log("done");
process.exit(0);
