import assert from "assert";
import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Canonical Employment-Type Classifier");
console.log("------------------------------------------------------------");

async function runTests() {
  // ── 1. POSITIVE ENGLISH INTERNSHIP TITLES ──
  const positiveEnglish = [
    "Software Engineer Intern",
    "Intern",
    "INTERN",
    "Internship",
    "Internships",
    "Founder's Office (Intern)",
    "Systems Engineer (Intern)",
    "UI/UX Designer (Intern)",
    "Frontend Developer - Intern",
    "Data Science Internship (Summer 2026)",
    "Product Management Intern, Core Platform",
  ];

  for (const title of positiveEnglish) {
    const res = classifyEmploymentType({ title });
    assert.strictEqual(
      res.standardType,
      "internship",
      `Failed: "${title}" must be classified as "internship", got "${res.standardType}"`
    );
    assert.strictEqual(res.prismaType, "internship");
    assert.strictEqual(res.prismaJobType, "internship");
  }
  console.log("✅ 1. Positive English internship tests passed.");

  // ── 2. NEGATIVE ENGLISH COLLISIONS (MUST NOT BE INTERNSHIP) ──
  const negativeEnglish = [
    "Internal Audit Manager",
    "International Growth Strategy Lead",
    "International Tax Director",
    "Internet Operations Engineer",
    "Interim Manager",
    "Intermediate Software Engineer",
    "Interval Data Engineer",
    "Senior Internet of Things Architect",
    "Director of Internal Communications",
  ];

  for (const title of negativeEnglish) {
    const res = classifyEmploymentType({ title });
    assert.notStrictEqual(
      res.standardType,
      "internship",
      `Failed: "${title}" must NOT be classified as "internship", got "${res.standardType}"`
    );
    assert.strictEqual(res.standardType, "full-time");
    assert.strictEqual(res.prismaType, "full_time");
  }
  console.log("✅ 2. Negative English collision tests passed.");

  // ── 3. TRAINEE TITLES (MUST NOT AUTOMATICALLY BE INTERNSHIP) ──
  const traineeTitles = [
    "Chemical Engineer Trainee",
    "Finance Trainee",
    "Marketing Trainee",
    "MERN Stack Trainee",
    "Graduate Engineer Trainee",
    "Software Developer Trainee",
    "Trainee Software Developer",
  ];

  for (const title of traineeTitles) {
    const res = classifyEmploymentType({ title });
    assert.notStrictEqual(
      res.standardType,
      "internship",
      `Failed: "${title}" must NOT be classified as "internship" by title alone, got "${res.standardType}"`
    );
    assert.strictEqual(res.standardType, "full-time");
  }
  console.log("✅ 3. Trainee distinction tests passed.");

  // ── 4. APPRENTICE TITLES (MUST NOT AUTOMATICALLY BE INTERNSHIP) ──
  const apprenticeTitles = [
    "Apprentice",
    "Technical Apprentice",
    "Experienced Apprentice Electrician",
    "Plumber Apprentice",
  ];

  for (const title of apprenticeTitles) {
    const res = classifyEmploymentType({ title });
    assert.notStrictEqual(
      res.standardType,
      "internship",
      `Failed: "${title}" must NOT be classified as "internship" by title alone, got "${res.standardType}"`
    );
    assert.strictEqual(res.standardType, "full-time");
  }
  console.log("✅ 4. Apprentice distinction tests passed.");

  // ── 5. CO-OP TITLES (MUST NOT AUTOMATICALLY BE INTERNSHIP) ──
  const coopTitles = [
    "Winter 2027 Co-op Student",
    "Engineering Co-op",
    "Software Co-op Associate",
  ];

  for (const title of coopTitles) {
    const res = classifyEmploymentType({ title });
    assert.notStrictEqual(
      res.standardType,
      "internship",
      `Failed: "${title}" must NOT be classified as "internship" by title alone, got "${res.standardType}"`
    );
  }
  console.log("✅ 5. Co-op distinction tests passed.");

  // ── 6. MULTILINGUAL INTERNSHIP TERMS ──
  const multilingualTitles = [
    { title: "Estagiário de Desenvolvimento de Software", expected: "internship" },
    { title: "Estagiária em Engenharia", expected: "internship" },
    { title: "Estágio em TI", expected: "internship" },
    { title: "Practicante de Sistemas", expected: "internship" },
    { title: "Pasantía en Recursos Humanos", expected: "internship" },
    { title: "Pasante de Desarrollo Web", expected: "internship" },
    { title: "Stagiaire Développeur Python", expected: "internship" },
    { title: "Stagiair Front-end", expected: "internship" },
    { title: "Schülerpraktikum Informatik", expected: "internship" },
    { title: "Praktikum Softwareentwicklung", expected: "internship" },
    { title: "Praktikant Data Science", expected: "internship" },
    { title: "Stajyeri Yazılım Mühendisi", expected: "internship" },
    { title: "Tirocinio Formativo Sviluppatore", expected: "internship" },
    { title: "Stagista Web Designer", expected: "internship" },
  ];

  for (const { title, expected } of multilingualTitles) {
    const res = classifyEmploymentType({ title });
    assert.strictEqual(
      res.standardType,
      expected,
      `Failed: Multilingual "${title}" must be classified as "${expected}", got "${res.standardType}"`
    );
  }
  console.log("✅ 6. Multilingual internship tests passed.");

  // ── 7. CONFLICT AND PRECEDENCE CASES ──

  // Case A: Title says Intern, raw metadata says full-time -> Title wins (internship)
  const conflictA = classifyEmploymentType({
    title: "Software Engineer Intern",
    rawType: "full-time",
  });
  assert.strictEqual(conflictA.standardType, "internship");
  assert.strictEqual(conflictA.prismaType, "internship");
  assert.strictEqual(conflictA.prismaJobType, "internship");
  assert.strictEqual(conflictA.matchedBy, "title_internship");

  // Case B: Title is non-intern collision ("Internal Audit Manager"), raw metadata says "internship"
  // Buggy scraper tagged it as internship -> Guard rejects buggy metadata -> full-time
  const conflictB = classifyEmploymentType({
    title: "Internal Audit Manager",
    rawType: "internship",
  });
  assert.strictEqual(conflictB.standardType, "full-time");
  assert.strictEqual(conflictB.prismaType, "full_time");

  // Case C: Legitimate non-intern title with explicit valid metadata
  const metaContract = classifyEmploymentType({
    title: "React Developer",
    rawType: "contract",
  });
  assert.strictEqual(metaContract.standardType, "contract");
  assert.strictEqual(metaContract.prismaType, "contract");
  assert.strictEqual(metaContract.prismaJobType, "contract");

  const metaPartTime = classifyEmploymentType({
    title: "Customer Support Specialist",
    rawType: "part-time",
  });
  assert.strictEqual(metaPartTime.standardType, "part-time");
  assert.strictEqual(metaPartTime.prismaType, "part_time");

  console.log("✅ 7. Conflict and precedence tests passed.");

  // ── 8. CONTRACT / TEMPORARY / FREELANCE TITLE CASES ──
  const otherTypes = [
    { title: "Contract React Native Engineer", expected: "contract", prisma: "contract" },
    { title: "Temporary Data Entry Clerk", expected: "temporary", prisma: "contract" },
    { title: "Freelance Technical Writer", expected: "freelance", prisma: "freelance" },
    { title: "Part-time Math Tutor", expected: "part-time", prisma: "part_time" },
  ];

  for (const { title, expected, prisma } of otherTypes) {
    const res = classifyEmploymentType({ title });
    assert.strictEqual(res.standardType, expected, `Failed for "${title}"`);
    assert.strictEqual(res.prismaType, prisma, `Failed prismaType for "${title}"`);
  }
  console.log("✅ 8. Contract/temporary/freelance title tests passed.");

  // ── 9. NORMALIZATION, WHITESPACE & CASING ──
  const edgeCases = [
    { input: { title: "   SOFTWARE ENGINEER INTERN   " }, expected: "internship" },
    { input: { rawType: "FULL_TIME" }, expected: "full-time" },
    { input: { rawType: "part time" }, expected: "part-time" },
    { input: { rawType: "C2C" }, expected: "contract" },
    { input: { rawType: "1099" }, expected: "contract" },
    { input: { rawType: "temp" }, expected: "temporary" },
    { input: { title: "" }, expected: "full-time" },
    { input: { title: null, rawType: null }, expected: "full-time" },
  ];

  for (const { input, expected } of edgeCases) {
    const res = classifyEmploymentType(input);
    assert.strictEqual(res.standardType, expected, `Failed for ${JSON.stringify(input)}`);
  }
  console.log("✅ 9. Normalization, whitespace, and edge cases passed.");

  console.log("------------------------------------------------------------");
  console.log("ALL EMPLOYMENT TYPE CLASSIFIER TESTS PASSED SUCCESSFULLY! 🎉");
  console.log("------------------------------------------------------------");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
