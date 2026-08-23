import assert from "assert";
import { RawAIAnalysisSchema } from "../lib/schemas/resume-analyzer-schema";
import { verifyEvidenceClaim, verifyAndCleanEvidenceList } from "../lib/resume-evidence-verifier";
import { classifySkillsInternal } from "../lib/skill-classifier";
import { GroqValidationSchema } from "../lib/groq-resume-validator";

console.log("==========================================");
console.log(" Running Resume Analyzer Accuracy Tests ");
console.log("==========================================");

// Test 1: Zod Schema Validation
console.log("\nTest 1: Validating Raw AI Response with Zod Schema...");
const sampleAiRaw = {
  verdict: {
    verdict: "Strong candidate with fullstack expertise.",
    wouldShortlist: "YES",
    shortlistingProbability: "85% High",
    atsPassProbability: "90% High",
    marketCompetitiveness: "Top 10%",
    resumeTier: "Tier 1 - Strong Candidate",
    careerCategory: "Senior Engineer",
    peerBenchmarkComparison: "Top tier candidate.",
    topStrengths: ["React", "Node.js"],
    biggestWeakness: "Lacks quantified metrics in bullet points",
    recommendedRoles: ["Senior Fullstack Engineer"],
  },
  scores: {
    overall: { score: 92, maxScore: 100, reason: "Excellent resume", evidence: ["Engineered scalable Next.js dashboard"] },
    skills: { score: 88, maxScore: 100, reason: "Solid skills", evidence: ["Proficient in TypeScript, React, PostgreSQL"] },
  },
  skills: {
    programmingLanguages: ["TypeScript", "JavaScript"],
    frameworks: ["React", "Next.js"],
    databases: ["PostgreSQL"],
    cloud: ["AWS"],
  },
};

const parsed = RawAIAnalysisSchema.safeParse(sampleAiRaw);
assert.strictEqual(parsed.success, true, "RawAIAnalysisSchema must successfully parse valid AI output");
if (parsed.success) {
  assert.strictEqual(parsed.data.verdict?.wouldShortlist, "YES");
  assert.strictEqual(parsed.data.scores?.overall?.score, 92);
}
console.log("  ✓ Zod Schema validation passed successfully");

// Test 2: Deterministic Evidence Verifier (Exact & Fuzzy Matching)
console.log("\nTest 2: Verifying Evidence Claims against Resume Text...");
const sampleResumeText = `
John Doe
Software Engineer
Email: john@example.com | Phone: +1 555 123 4567

EXPERIENCE
Acme Corp — Senior Fullstack Developer (2022 - Present)
• Engineered scalable Next.js dashboard reducing load time by 45%.
• Proficient in TypeScript, React, PostgreSQL, and AWS S3 infrastructure.

SKILLS
TypeScript, React, Next.js, Node.js, PostgreSQL, AWS, Docker
`;

const validClaim = "Engineered scalable Next.js dashboard reducing load time by 45%.";
const resValid = verifyEvidenceClaim(validClaim, sampleResumeText);
assert.strictEqual(resValid.verified, true, "Verbatim quote must be verified as true");
assert.strictEqual(resValid.confidence, 1.0, "Exact match must have confidence 1.0");

const fakeClaim = "Built an iOS mobile app using Swift for 50,000 active users";
const resFake = verifyEvidenceClaim(fakeClaim, sampleResumeText);
assert.strictEqual(resFake.verified, false, "Fabricated quote must be rejected as unverified");

const cleanEv = verifyAndCleanEvidenceList([validClaim, fakeClaim], sampleResumeText);
assert.strictEqual(cleanEv.verifiedEvidence.length, 1, "Only verified evidence must remain");
assert.strictEqual(cleanEv.verifiedEvidence[0], validClaim);
assert.strictEqual(cleanEv.unverifiedClaims[0], fakeClaim);
console.log("  ✓ Evidence verification correctly identified real vs fabricated quotes");

// Test 3: Skill Classification (Explicit vs Inferred)
console.log("\nTest 3: Internal Skill Classification (Explicit vs Inferred)...");
const aiSkillsInput = {
  programmingLanguages: ["TypeScript", "JavaScript", "Python"], // Python is not in resume
  frameworks: ["React", "Next.js"],
  databases: ["PostgreSQL"],
  cloud: ["AWS"],
  devops: ["Kubernetes"], // Kubernetes is not in resume
  aiMl: [],
  tools: ["Docker"],
  softSkills: [],
  missing: [],
  recommended: [],
  trendingSkills: [],
  nextToLearn: [],
};

const skillClassResult = classifySkillsInternal(sampleResumeText, aiSkillsInput);
assert(skillClassResult.confirmedSkillsList.includes("TypeScript"), "Explicit skills must be in confirmed list");
assert(skillClassResult.confirmedSkillsList.includes("React"), "Explicit skills must be in confirmed list");
assert(!skillClassResult.cleanedSkillsBreakdown.programmingLanguages.includes("Python"), "Inferred skill Python must be removed from confirmed breakdown");
assert(!skillClassResult.cleanedSkillsBreakdown.devops.includes("Kubernetes"), "Inferred skill Kubernetes must be removed from confirmed breakdown");
console.log("  ✓ Internal skill classification successfully filtered inferred skills");

// Test 4: Groq Validation Schema
console.log("\nTest 4: Groq Validation Zod Schema Parsing...");
const sampleGroqResult = {
  careerCategory: { status: "agree", reason: "Candidate has 3+ years experience as Senior Fullstack Developer" },
  verdict: { status: "agree", reason: "Solid experience and tech stack" },
  findingValidation: [
    { finding: "Lacks quantified metrics in bullet points", status: "unsupported", reason: "Resume mentions 45% load time reduction" }
  ],
  unsupportedSkills: ["Kubernetes"],
  confidence: 0.9,
};

const parsedGroq = GroqValidationSchema.safeParse(sampleGroqResult);
assert.strictEqual(parsedGroq.success, true, "GroqValidationSchema must parse valid Groq validation output");
if (parsedGroq.success) {
  assert.strictEqual(parsedGroq.data.verdict.status, "agree");
  assert.strictEqual(parsedGroq.data.unsupportedSkills[0], "Kubernetes");
}
console.log("  ✓ Groq validation schema parsing passed");

console.log("\n==========================================");
console.log(" ✅ ALL RESUME ANALYZER ACCURACY TESTS PASSED!");
console.log("==========================================");
