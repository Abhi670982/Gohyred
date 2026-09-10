import assert from "assert";
import { parseQueryIntent } from "@/lib/taxonomy/query-parser";
import {
  calculateQueryRelevance,
  calculateFinalRelevance,
  RelevanceJobCandidate,
} from "@/lib/taxonomy/relevance";

console.log("============================================================");
console.log("Phase 3C — Query-Aware Semantic Relevance Engine Test Suite");
console.log("============================================================");

let totalTestCases = 0;
let passedTestCases = 0;

function runTest(name: string, fn: () => void) {
  totalTestCases++;
  try {
    fn();
    passedTestCases++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ❌ Test Failure in: ${name}`);
    console.error(err);
    throw err;
  }
}

// ───────────────────────────────────────────────────────────────────────────
// 1. Exact Occupation
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 1: Exact canonical occupation assigns Tier A (+40 points)", () => {
  const intent = parseQueryIntent("backend engineer");
  const job: RelevanceJobCandidate = {
    title: "Backend Engineer",
    skills: ["Java"],
  };
  const res = calculateQueryRelevance(job, intent);
  assert.strictEqual(res.breakdown.occupationTier, "TIER_A_CANONICAL");
  assert.strictEqual(res.breakdown.occupationScore, 40);
  assert.strictEqual(res.queryRelevanceScore, 40);
});

// ───────────────────────────────────────────────────────────────────────────
// 2. Exact Occupation + Skills
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 2: Exact occupation + query skills up to cap (+65 points)", () => {
  const intent = parseQueryIntent("backend engineer python django");
  const jobA: RelevanceJobCandidate = {
    title: "Backend Engineer (Python / Django)",
    skills: ["Python", "Django"],
  };
  const resA = calculateQueryRelevance(jobA, intent);
  assert.strictEqual(resA.breakdown.occupationScore, 40);
  assert.strictEqual(resA.breakdown.skillScore, 25); // capped at 25
  assert.strictEqual(resA.queryRelevanceScore, 65);

  const jobB: RelevanceJobCandidate = {
    title: "Backend Engineer",
    skills: ["Python"],
  };
  const resB = calculateQueryRelevance(jobB, intent);
  assert.strictEqual(resB.breakdown.occupationScore, 40);
  assert.strictEqual(resB.breakdown.skillScore, 10); // explicit skill match
  assert.strictEqual(resB.queryRelevanceScore, 50);

  assert.ok(resA.queryRelevanceScore > resB.queryRelevanceScore);
});

// ───────────────────────────────────────────────────────────────────────────
// 3. Alias Occupation
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 3: Verified occupation aliases receive Tier B (+35 points)", () => {
  const intent = parseQueryIntent("backend engineer");
  const job: RelevanceJobCandidate = {
    title: "Server-side Developer",
    skills: [],
  };
  const res = calculateQueryRelevance(job, intent);
  assert.strictEqual(res.breakdown.occupationTier, "TIER_B_ALIAS");
  assert.strictEqual(res.breakdown.occupationScore, 35);
  assert.strictEqual(res.queryRelevanceScore, 35);
});

// ───────────────────────────────────────────────────────────────────────────
// 4. Same-Profession Sibling
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 4: Same-profession siblings receive Tier C (+20 points)", () => {
  const intent = parseQueryIntent("backend engineer");
  const jobSibling: RelevanceJobCandidate = {
    title: "Full Stack Engineer",
    skills: [],
  };
  const res = calculateQueryRelevance(jobSibling, intent);
  assert.strictEqual(res.breakdown.occupationTier, "TIER_C_SIBLING");
  assert.strictEqual(res.breakdown.occupationScore, 20);
  assert.strictEqual(res.queryRelevanceScore, 20);
});

// ───────────────────────────────────────────────────────────────────────────
// 5. Occupation vs Skill Tradeoff (Option B: Strong Preference)
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 5: Same-profession sibling with strong matching skills can outrank empty-skill exact title", () => {
  const intent = parseQueryIntent("backend engineer python django");

  // Candidate A: Exact Backend Engineer, 0 Python/Django evidence
  const jobA: RelevanceJobCandidate = {
    title: "Backend Engineer",
    skills: ["PHP", "Laravel"],
  };
  const resA = calculateQueryRelevance(jobA, intent);
  assert.strictEqual(resA.breakdown.occupationScore, 40);
  assert.strictEqual(resA.breakdown.skillScore, 0);
  assert.strictEqual(resA.queryRelevanceScore, 40);

  // Candidate B: Software Engineer sibling with full Python + Django evidence
  const jobB: RelevanceJobCandidate = {
    title: "Software Engineer (Python, Django)",
    skills: ["Python", "Django"],
  };
  const resB = calculateQueryRelevance(jobB, intent);
  assert.strictEqual(resB.breakdown.occupationScore, 20); // Tier C sibling
  assert.strictEqual(resB.breakdown.skillScore, 25); // max query skills
  assert.strictEqual(resB.queryRelevanceScore, 45);

  // Candidate B legitimately edges out Candidate A by 5 points under Option B
  assert.ok(resB.queryRelevanceScore > resA.queryRelevanceScore);
});

// ───────────────────────────────────────────────────────────────────────────
// 6. Profile Hijacking Prevention
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 6: Profile suitability cannot overpower explicit query intent", () => {
  const intent = parseQueryIntent("senior frontend engineer react");

  // Candidate A: Frontend React job (low suitability for backend profile)
  const jobA: RelevanceJobCandidate = {
    title: "Senior Frontend Engineer",
    skills: ["React", "TypeScript"],
  };
  const relA = calculateQueryRelevance(jobA, intent);
  const finalA = calculateFinalRelevance(relA, 20); // Profile suitability = 20 (bonus +3)
  assert.strictEqual(relA.queryRelevanceScore, 60); // 40 occ + 10 sen + 10 explicit skill
  assert.strictEqual(finalA.finalScore, 63);

  // Candidate B: Senior Backend Engineer (near perfect suitability for backend profile)
  const jobB: RelevanceJobCandidate = {
    title: "Senior Backend Engineer",
    skills: ["Python", "Django", "AWS"],
  };
  const relB = calculateQueryRelevance(jobB, intent);
  const finalB = calculateFinalRelevance(relB, 95); // Profile suitability = 95 (bonus +14)

  // relB gets hit with direct role collision penalty (-20)
  assert.strictEqual(relB.breakdown.mismatchPenalty, 20);
  assert.strictEqual(relB.queryRelevanceScore, 0); // clamped at 0
  assert.strictEqual(finalB.finalScore, 14); // 0 + 14 = 14

  assert.ok(finalA.finalScore > finalB.finalScore);
});

// ───────────────────────────────────────────────────────────────────────────
// 7. Extreme Profile Test
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 7: Maximum profile bonus (+15) cannot overpower an exact occupation match", () => {
  const intent = parseQueryIntent("frontend engineer react");

  // Unrelated job with 100% profile suitability
  const unrelatedJob: RelevanceJobCandidate = {
    title: "Sales Account Executive",
    skills: [],
  };
  const relUnrelated = calculateQueryRelevance(unrelatedJob, intent);
  const finalUnrelated = calculateFinalRelevance(relUnrelated, 100);
  assert.strictEqual(relUnrelated.queryRelevanceScore, 0);
  assert.strictEqual(finalUnrelated.finalScore, 15); // max bonus 15

  // Exact occupation with 0 skills and 0 profile suitability
  const exactJob: RelevanceJobCandidate = {
    title: "Frontend Engineer",
    skills: [],
  };
  const relExact = calculateQueryRelevance(exactJob, intent);
  const finalExact = calculateFinalRelevance(relExact, 0);
  assert.strictEqual(relExact.queryRelevanceScore, 40);
  assert.strictEqual(finalExact.finalScore, 40);

  assert.ok(finalExact.finalScore > finalUnrelated.finalScore);
});

// ───────────────────────────────────────────────────────────────────────────
// 8. Seniority Hierarchy
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 8: Ranks seniority monotonically (Senior > Lead > Mid > incompatible Junior)", () => {
  const intent = parseQueryIntent("senior backend engineer");

  const jobSenior: RelevanceJobCandidate = { title: "Senior Backend Engineer" };
  const jobLead: RelevanceJobCandidate = { title: "Lead Backend Engineer" };
  const jobMid: RelevanceJobCandidate = { title: "Backend Engineer" };
  const jobFresher: RelevanceJobCandidate = { title: "Fresher Backend Engineer" };

  const scoreSenior = calculateQueryRelevance(jobSenior, intent).queryRelevanceScore;
  const scoreLead = calculateQueryRelevance(jobLead, intent).queryRelevanceScore;
  const scoreMid = calculateQueryRelevance(jobMid, intent).queryRelevanceScore;
  const scoreFresher = calculateQueryRelevance(jobFresher, intent).queryRelevanceScore;

  assert.strictEqual(scoreSenior, 50); // 40 occ + 10 exact seniority
  assert.strictEqual(scoreLead, 45);   // 40 occ + 5 adjacent seniority
  assert.strictEqual(scoreMid, 40);    // 40 occ + 0 neutral/mid
  assert.strictEqual(scoreFresher, 30); // 40 occ - 10 incompatible seniority

  assert.ok(scoreSenior > scoreLead);
  assert.ok(scoreLead > scoreMid);
  assert.ok(scoreMid > scoreFresher);
});

// ───────────────────────────────────────────────────────────────────────────
// 9. Cross-Occupation Collision
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 9: Penalizes direct role collisions between Frontend and Backend", () => {
  const intent = parseQueryIntent("frontend engineer react");

  const jobFrontend: RelevanceJobCandidate = { title: "Frontend Engineer", skills: ["React"] };
  const jobSibling: RelevanceJobCandidate = { title: "Software Engineer", skills: ["React"] };
  const jobBackend: RelevanceJobCandidate = { title: "Backend Engineer", skills: ["React"] };
  const jobSales: RelevanceJobCandidate = { title: "Sales Engineer", skills: ["React"] };

  const scoreFrontend = calculateQueryRelevance(jobFrontend, intent).queryRelevanceScore;
  const scoreSibling = calculateQueryRelevance(jobSibling, intent).queryRelevanceScore;
  const scoreBackend = calculateQueryRelevance(jobBackend, intent).queryRelevanceScore;
  const scoreSales = calculateQueryRelevance(jobSales, intent).queryRelevanceScore;

  assert.strictEqual(scoreFrontend, 50); // 40 occ + 10 explicit skill
  assert.strictEqual(scoreSibling, 30);  // 20 sibling + 10 explicit skill
  assert.strictEqual(scoreBackend, 0);   // 0 occ + 10 skill - 20 collision penalty = 0
  assert.strictEqual(scoreSales, 0);     // 0 occ + 10 skill - 20 collision penalty = 0

  assert.ok(scoreFrontend > scoreSibling);
  assert.ok(scoreSibling > scoreBackend);
});

// ───────────────────────────────────────────────────────────────────────────
// 10. Cross-Profession Collision & Cross-Functional Exception
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 10: Preserves cross-functional analytics context for Financial Analyst queries", () => {
  const intent = parseQueryIntent("financial analyst");

  const jobFinancialAnalyst: RelevanceJobCandidate = {
    title: "Financial Analyst",
    department: "FINANCE",
  };
  const jobDataAnalystFinance: RelevanceJobCandidate = {
    title: "Data Analyst — Financial Services",
    department: "DATA",
  };
  const jobAccountant: RelevanceJobCandidate = {
    title: "Senior Accountant",
    department: "FINANCE",
  };
  const jobDataAnalystGeneral: RelevanceJobCandidate = {
    title: "Data Analyst",
    department: "DATA",
  };
  const jobSoftwareEng: RelevanceJobCandidate = {
    title: "Software Engineer",
    department: "TECH",
    description: "Financial analysis experience is a plus.",
  };

  const scoreFA = calculateQueryRelevance(jobFinancialAnalyst, intent).queryRelevanceScore;
  const scoreDAFinance = calculateQueryRelevance(jobDataAnalystFinance, intent).queryRelevanceScore;
  const scoreAcc = calculateQueryRelevance(jobAccountant, intent).queryRelevanceScore;
  const scoreDAGeneral = calculateQueryRelevance(jobDataAnalystGeneral, intent).queryRelevanceScore;
  const scoreSE = calculateQueryRelevance(jobSoftwareEng, intent).queryRelevanceScore;

  assert.strictEqual(scoreFA, 40); // Tier A canonical
  assert.strictEqual(scoreAcc, 20); // Tier C same-profession sibling (Finance & Accounting)
  assert.strictEqual(scoreDAFinance, 10); // Tier D + domain context, no -25 collision
  assert.strictEqual(scoreDAGeneral, 0); // Collision penalty
  assert.strictEqual(scoreSE, 0); // Cross-profession collision penalty

  assert.ok(scoreFA > scoreAcc);
  assert.ok(scoreAcc > scoreDAFinance);
  assert.ok(scoreDAFinance > scoreDAGeneral);
});

// ───────────────────────────────────────────────────────────────────────────
// 11. Long Description Keyword Capping
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 11: Prevents repeated description mentions from overpowering title/structured skills", () => {
  const intent = parseQueryIntent("backend engineer python");

  const jobTitlePython: RelevanceJobCandidate = {
    title: "Backend Engineer — Python",
    skills: [],
  };
  const jobSkillPython: RelevanceJobCandidate = {
    title: "Backend Engineer",
    skills: ["Python"],
  };
  const jobDescPythonSpam: RelevanceJobCandidate = {
    title: "Software Engineer",
    skills: [],
    description: "Python Python Python Python Python Python Python Python Python Python",
  };

  const scoreTitle = calculateQueryRelevance(jobTitlePython, intent).queryRelevanceScore;
  const scoreSkill = calculateQueryRelevance(jobSkillPython, intent).queryRelevanceScore;
  const scoreDesc = calculateQueryRelevance(jobDescPythonSpam, intent).queryRelevanceScore;

  assert.strictEqual(scoreTitle, 55); // 40 occ + 15 title skill
  assert.strictEqual(scoreSkill, 50); // 40 occ + 10 explicit skill
  assert.strictEqual(scoreDesc, 25);  // 20 sibling + 5 description skill cap

  assert.ok(scoreTitle > scoreSkill);
  assert.ok(scoreSkill > scoreDesc);
});

// ───────────────────────────────────────────────────────────────────────────
// 12. Generic Queries
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 12: Generic queries remain broad with zero false occupation precision", () => {
  const genericQueries = ["engineer", "developer", "analyst", "manager"];

  for (const q of genericQueries) {
    const intent = parseQueryIntent(q);
    const job: RelevanceJobCandidate = { title: "Software Engineer" };
    const res = calculateQueryRelevance(job, intent);

    assert.strictEqual(intent.occupation, null);
    assert.strictEqual(res.breakdown.occupationTier, "TIER_E_NONE");
    assert.strictEqual(res.breakdown.occupationScore, 0);
    // Generic queries with no resolved occupation should receive baseline scores <= 10
    assert.ok(res.queryRelevanceScore <= 10, `Query "${q}" got score ${res.queryRelevanceScore}`);
  }
});

// ───────────────────────────────────────────────────────────────────────────
// 13. Anonymous Users
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 13: FinalScore equals QueryRelevance for anonymous users (ProfileSuitability = 0)", () => {
  const intent = parseQueryIntent("data scientist python");
  const job: RelevanceJobCandidate = {
    title: "Data Scientist",
    skills: ["Python"],
  };
  const queryRel = calculateQueryRelevance(job, intent);
  const finalRel = calculateFinalRelevance(queryRel, 0);

  assert.strictEqual(finalRel.finalScore, queryRel.queryRelevanceScore);
  assert.strictEqual(finalRel.profileBonus, 0);
});

// ───────────────────────────────────────────────────────────────────────────
// 14. No-Query Browsing
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 14: Preserves exact profile suitability when query is empty", () => {
  const emptyIntent = parseQueryIntent("");
  const job: RelevanceJobCandidate = { title: "Backend Engineer" };
  const queryRel = calculateQueryRelevance(job, emptyIntent);
  const finalRel = calculateFinalRelevance(queryRel, 78);

  assert.strictEqual(queryRel.hasExplicitQuery, false);
  assert.strictEqual(queryRel.queryRelevanceScore, 0);
  assert.strictEqual(finalRel.finalScore, 78);
  assert.strictEqual(finalRel.profileSuitabilityScore, 78);
});

// ───────────────────────────────────────────────────────────────────────────
// 15. Employment Type Natural-Language Intent
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 15: Assigns +5 bonus for natural-language employment type intent", () => {
  const intentContract = parseQueryIntent("contract backend engineer");
  const jobContract: RelevanceJobCandidate = {
    title: "Backend Engineer (Contract)",
    type: "contract",
  };
  const jobFullTime: RelevanceJobCandidate = {
    title: "Backend Engineer",
    type: "full-time",
  };

  const scoreContract = calculateQueryRelevance(jobContract, intentContract).queryRelevanceScore;
  const scoreFullTime = calculateQueryRelevance(jobFullTime, intentContract).queryRelevanceScore;

  assert.strictEqual(scoreContract, 45); // 40 occ + 5 emp
  assert.strictEqual(scoreFullTime, 40); // 40 occ + 0 emp
  assert.ok(scoreContract > scoreFullTime);
});

// ───────────────────────────────────────────────────────────────────────────
// 16. Work Mode Natural-Language Intent
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 16: Assigns +5 bonus for natural-language work mode intent", () => {
  const intentRemote = parseQueryIntent("remote backend engineer");
  const jobRemote: RelevanceJobCandidate = {
    title: "Backend Engineer",
    isRemote: true,
  };
  const jobOnsite: RelevanceJobCandidate = {
    title: "Backend Engineer",
    isRemote: false,
    locationType: "onsite",
  };

  const scoreRemote = calculateQueryRelevance(jobRemote, intentRemote).queryRelevanceScore;
  const scoreOnsite = calculateQueryRelevance(jobOnsite, intentRemote).queryRelevanceScore;

  assert.strictEqual(scoreRemote, 45); // 40 occ + 5 work mode
  assert.strictEqual(scoreOnsite, 40); // 40 occ + 0 work mode
  assert.ok(scoreRemote > scoreOnsite);
});

// ───────────────────────────────────────────────────────────────────────────
// 17. Specialization Hierarchies
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 17: Rewards domain specializations (React, iOS, NLP, Automation, UX Research)", () => {
  const specs = [
    { query: "ios developer", jobTitle: "iOS Developer (Swift)" },
    { query: "react developer", jobTitle: "React Frontend Engineer" },
    { query: "qa automation engineer", jobTitle: "QA Automation Engineer" },
    { query: "ux designer", jobTitle: "Product Designer (UX Research)" },
    { query: "ai engineer", jobTitle: "Machine Learning Engineer (Generative AI / LLM)" },
  ];

  for (const item of specs) {
    const intent = parseQueryIntent(item.query);
    const job: RelevanceJobCandidate = { title: item.jobTitle };
    const res = calculateQueryRelevance(job, intent);

    assert.ok(res.breakdown.specializationScore >= 5, `Query "${item.query}" got specializationScore ${res.breakdown.specializationScore}`);
  }
});

// ───────────────────────────────────────────────────────────────────────────
// 18. Collision Guards & False-Positive Boundaries
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 18: Collision guards prevent false positives (Executive Assistant, Interior Architect, International)", () => {
  const intentExec = parseQueryIntent("executive assistant");
  assert.strictEqual(intentExec.occupation, null);

  const intentArch = parseQueryIntent("interior architect");
  assert.strictEqual(intentArch.occupation, null);

  const intentIntern = parseQueryIntent("international business");
  assert.notStrictEqual(intentIntern.employmentType, "internship");

  const intentInternet = parseQueryIntent("internet security engineer");
  assert.notStrictEqual(intentInternet.employmentType, "internship");
  assert.strictEqual(intentInternet.occupation?.id, "security-engineer");
});

// ───────────────────────────────────────────────────────────────────────────
// 19. Score Invariants
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 19: Strict mathematical score invariants hold across all combinations", () => {
  const testCases: Array<{ q: string; job: RelevanceJobCandidate; profileScore: number }> = [
    { q: "senior backend engineer python django", job: { title: "Senior Backend Engineer", skills: ["Python", "Django"] }, profileScore: 90 },
    { q: "frontend react", job: { title: "HR Recruiter" }, profileScore: 100 },
    { q: "", job: { title: "Software Engineer" }, profileScore: 55 },
    { q: "junior accountant", job: { title: "Chief Financial Officer" }, profileScore: 80 },
  ];

  for (const tc of testCases) {
    const intent = parseQueryIntent(tc.q);
    const queryRel = calculateQueryRelevance(tc.job, intent);
    const finalRel = calculateFinalRelevance(queryRel, tc.profileScore);

    assert.ok(queryRel.queryRelevanceScore >= 0);
    assert.ok(queryRel.queryRelevanceScore <= 100);
    assert.ok(finalRel.finalScore >= 0);
    assert.ok(finalRel.finalScore <= 100);
    assert.ok(finalRel.profileBonus <= 15);
    assert.ok(!Number.isNaN(finalRel.finalScore));
    assert.ok(Number.isFinite(finalRel.finalScore));
  }
});

// ───────────────────────────────────────────────────────────────────────────
// 20. Determinism
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 20: Deterministic scoring produces strictly identical results across multiple executions", () => {
  const intent = parseQueryIntent("senior devops engineer aws kubernetes");
  const job: RelevanceJobCandidate = {
    title: "Senior DevOps Engineer",
    skills: ["AWS", "Kubernetes", "Docker"],
    isRemote: true,
  };

  const run1 = calculateFinalRelevance(calculateQueryRelevance(job, intent), 85);
  const run2 = calculateFinalRelevance(calculateQueryRelevance(job, intent), 85);
  const run3 = calculateFinalRelevance(calculateQueryRelevance(job, intent), 85);

  assert.deepStrictEqual(run1, run2);
  assert.deepStrictEqual(run2, run3);
});

// ───────────────────────────────────────────────────────────────────────────
// 21. Multi-Occupation Scoring
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 21: Multi-occupation query evaluates max occupation score and prevents double counting", () => {
  const intent = parseQueryIntent("backend or full stack engineer");
  assert.strictEqual(intent.occupations.length, 2);

  const backendJob: RelevanceJobCandidate = { title: "Backend Engineer", skills: [] };
  const fullstackJob: RelevanceJobCandidate = { title: "Full Stack Engineer", skills: [] };
  const siblingJob: RelevanceJobCandidate = { title: "Software Engineer", skills: [] };
  const unrelatedJob: RelevanceJobCandidate = { title: "Recruiter", skills: [] };

  const relBackend = calculateQueryRelevance(backendJob, intent);
  const relFullstack = calculateQueryRelevance(fullstackJob, intent);
  const relSibling = calculateQueryRelevance(siblingJob, intent);
  const relUnrelated = calculateQueryRelevance(unrelatedJob, intent);

  assert.strictEqual(relBackend.breakdown.occupationScore, 40);
  assert.strictEqual(relFullstack.breakdown.occupationScore, 40);
  assert.strictEqual(relSibling.breakdown.occupationScore, 20); // sibling Tier C
  assert.strictEqual(relUnrelated.breakdown.occupationScore, 0);

  // Invariant: occupation score never exceeds 40
  assert.ok(relBackend.breakdown.occupationScore <= 40);
  assert.ok(relFullstack.breakdown.occupationScore <= 40);
});

// ───────────────────────────────────────────────────────────────────────────
// 22. Multi-Occupation Direct Role Collision Immunity
// ───────────────────────────────────────────────────────────────────────────
runTest("Group 22: Multi-occupation queries do not penalize requested occupations against each other", () => {
  const intent = parseQueryIntent("frontend or backend engineer");
  assert.strictEqual(intent.occupations.length, 2);

  const frontendJob: RelevanceJobCandidate = { title: "Frontend Engineer", skills: [] };
  const backendJob: RelevanceJobCandidate = { title: "Backend Engineer", skills: [] };

  const relFrontend = calculateQueryRelevance(frontendJob, intent);
  const relBackend = calculateQueryRelevance(backendJob, intent);

  assert.strictEqual(relFrontend.breakdown.mismatchPenalty, 0);
  assert.strictEqual(relBackend.breakdown.mismatchPenalty, 0);
  assert.strictEqual(relFrontend.queryRelevanceScore, 40);
  assert.strictEqual(relBackend.queryRelevanceScore, 40);
});

console.log("============================================================");
console.log(`✅ Phase 3C/4C Test Suite: ${passedTestCases}/${totalTestCases} Tests Passed (100% Green)`);
console.log("============================================================");

