import assert from "assert";
import {
  PROFESSIONS,
  PROFESSIONS_LIST,
  OCCUPATIONS,
  OCCUPATIONS_LIST,
  OCCUPATION_ALIASES,
  SORTED_OCCUPATION_ALIASES,
  parseQueryIntent,
} from "@/lib/taxonomy";

console.log("============================================================");
console.log("Phase 2 — Profession Taxonomy Hardened Unit Test Suite (2J)");
console.log("============================================================");

let totalTestCases = 0;

function trackTest(name: string, fn: () => void) {
  totalTestCases++;
  try {
    fn();
  } catch (err) {
    console.error(`❌ Test Failure in: ${name}`);
    throw err;
  }
}

async function runTaxonomyHardenedTests() {
  // ─── SUITE 1: ALIAS & ENTITY INTEGRITY CHECKS ──────────────────────────────
  console.log("\n[Suite 1] Verifying Canonical Entity & Alias Integrity...");

  trackTest("Canonical 10 Professions count", () => {
    assert.strictEqual(
      PROFESSIONS_LIST.length,
      10,
      `Expected exactly 10 MVP Professions, got ${PROFESSIONS_LIST.length}`
    );
  });

  trackTest("Canonical 30 Occupations count", () => {
    assert.strictEqual(
      OCCUPATIONS_LIST.length,
      30,
      `Expected exactly 30 Canonical Occupations, got ${OCCUPATIONS_LIST.length}`
    );
  });

  trackTest("Canonical 198 verified alias count (Phase 4C hardened)", () => {
    assert.strictEqual(
      OCCUPATION_ALIASES.length,
      198,
      `Expected exactly 198 alias mappings, got ${OCCUPATION_ALIASES.length}`
    );
  });

  trackTest("Every occupation references a valid profession", () => {
    for (const occ of OCCUPATIONS_LIST) {
      const prof = PROFESSIONS[occ.professionId];
      assert.ok(
        prof,
        `Occupation "${occ.name}" references invalid professionId "${occ.professionId}"`
      );
    }
  });

  trackTest("Every alias maps to a valid canonical occupation ID", () => {
    for (const item of OCCUPATION_ALIASES) {
      const occ = OCCUPATIONS[item.occupationId];
      assert.ok(
        occ,
        `Alias "${item.alias}" maps to invalid occupationId "${item.occupationId}"`
      );
    }
  });

  trackTest("No duplicate aliases map to conflicting occupation IDs", () => {
    const aliasMap = new Map<string, string>();
    for (const item of OCCUPATION_ALIASES) {
      const key = item.alias.toLowerCase();
      if (aliasMap.has(key)) {
        assert.strictEqual(
          aliasMap.get(key),
          item.occupationId,
          `Duplicate alias "${item.alias}" maps to conflicting occupations: "${aliasMap.get(key)}" vs "${item.occupationId}"`
        );
      } else {
        aliasMap.set(key, item.occupationId);
      }
    }
  });

  trackTest("Longest-match-first sorting behavior is strictly preserved", () => {
    for (let i = 0; i < SORTED_OCCUPATION_ALIASES.length - 1; i++) {
      assert.ok(
        SORTED_OCCUPATION_ALIASES[i].alias.length >= SORTED_OCCUPATION_ALIASES[i + 1].alias.length,
        `SORTED_OCCUPATION_ALIASES is not sorted longest-first at index ${i}`
      );
    }
  });

  // ─── SUITE 2: SOFTWARE ROLE DISAMBIGUATION ─────────────────────────────────
  console.log("[Suite 2] Testing Software Role Disambiguation...");

  trackTest("software engineer -> Software Engineer", () => {
    const q = parseQueryIntent("software engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
  });

  trackTest("frontend engineer -> Frontend Engineer", () => {
    const q = parseQueryIntent("frontend engineer");
    assert.strictEqual(q.occupation?.id, "frontend-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
  });

  trackTest("backend engineer -> Backend Engineer", () => {
    const q = parseQueryIntent("backend engineer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
  });

  trackTest("full stack engineer -> Full Stack Engineer", () => {
    const q = parseQueryIntent("full stack engineer");
    assert.strictEqual(q.occupation?.id, "fullstack-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
  });

  trackTest("mobile engineer -> Mobile Engineer", () => {
    const q = parseQueryIntent("mobile engineer");
    assert.strictEqual(q.occupation?.id, "mobile-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
  });

  trackTest("react developer -> Frontend Engineer (React)", () => {
    const q = parseQueryIntent("react developer");
    assert.strictEqual(q.occupation?.id, "frontend-engineer");
    assert.ok(q.skills.includes("react"));
  });

  trackTest("java developer -> Backend Engineer (Java)", () => {
    const q = parseQueryIntent("java developer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.ok(q.skills.includes("java"));
  });

  trackTest("python developer -> Backend Engineer (Python)", () => {
    const q = parseQueryIntent("python developer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.ok(q.skills.includes("python"));
  });

  trackTest("mern stack developer -> Full Stack Engineer (MERN)", () => {
    const q = parseQueryIntent("mern stack developer");
    assert.strictEqual(q.occupation?.id, "fullstack-engineer");
    assert.strictEqual(q.specialization, "MERN Stack");
  });

  // ─── SUITE 3: INFRASTRUCTURE & CLOUD DISAMBIGUATION ────────────────────────
  console.log("[Suite 3] Testing Infrastructure & Cloud Disambiguation...");

  trackTest("devops engineer -> DevOps Engineer", () => {
    const q = parseQueryIntent("devops engineer");
    assert.strictEqual(q.occupation?.id, "devops-engineer");
    assert.strictEqual(q.profession?.id, "infrastructure-cloud-devops");
    assert.notStrictEqual(q.occupation?.id, "software-engineer");
  });

  trackTest("site reliability engineer -> Site Reliability Engineer", () => {
    const q = parseQueryIntent("site reliability engineer");
    assert.strictEqual(q.occupation?.id, "sre");
    assert.strictEqual(q.profession?.id, "infrastructure-cloud-devops");
    assert.notStrictEqual(q.occupation?.id, "software-engineer");
  });

  trackTest("cloud engineer -> Cloud Engineer", () => {
    const q = parseQueryIntent("cloud engineer");
    assert.strictEqual(q.occupation?.id, "cloud-engineer");
    assert.strictEqual(q.profession?.id, "infrastructure-cloud-devops");
    assert.notStrictEqual(q.occupation?.id, "software-engineer");
  });

  trackTest("infrastructure terms do not collapse into generic Software Engineer", () => {
    const sysadmin = parseQueryIntent("sysadmin");
    assert.strictEqual(sysadmin.occupation?.id, "cloud-engineer");
    assert.notStrictEqual(sysadmin.occupation?.id, "software-engineer");

    const platform = parseQueryIntent("platform engineer");
    assert.strictEqual(platform.occupation?.id, "devops-engineer");
    assert.notStrictEqual(platform.occupation?.id, "software-engineer");
  });

  // ─── SUITE 4: DATA & ARTIFICIAL INTELLIGENCE ───────────────────────────────
  console.log("[Suite 4] Testing Data & Artificial Intelligence...");

  trackTest("data engineer -> Data Engineer", () => {
    const q = parseQueryIntent("data engineer");
    assert.strictEqual(q.occupation?.id, "data-engineer");
    assert.strictEqual(q.profession?.id, "data-ai");
  });

  trackTest("data analyst -> Data Analyst", () => {
    const q = parseQueryIntent("data analyst");
    assert.strictEqual(q.occupation?.id, "data-analyst");
    assert.strictEqual(q.profession?.id, "data-ai");
  });

  trackTest("business analyst -> Business Analyst (Operations/Support)", () => {
    const q = parseQueryIntent("business analyst");
    assert.strictEqual(q.occupation?.id, "business-analyst");
    assert.strictEqual(q.profession?.id, "operations-marketing-support");
  });

  trackTest("data scientist -> Data Scientist", () => {
    const q = parseQueryIntent("data scientist");
    assert.strictEqual(q.occupation?.id, "data-scientist");
    assert.strictEqual(q.profession?.id, "data-ai");
  });

  trackTest("machine learning engineer -> Machine Learning Engineer", () => {
    const q = parseQueryIntent("machine learning engineer");
    assert.strictEqual(q.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(q.profession?.id, "data-ai");
    assert.notStrictEqual(q.occupation?.id, "data-scientist");
  });

  trackTest("ai engineer -> Machine Learning Engineer (Generative AI)", () => {
    const q = parseQueryIntent("ai engineer");
    assert.strictEqual(q.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(q.specialization, "Generative AI / LLM");
    assert.strictEqual(q.profession?.id, "data-ai");
  });

  trackTest("bare 'machine learning' does not incorrectly resolve to Data Scientist", () => {
    const q = parseQueryIntent("machine learning");
    assert.notStrictEqual(q.occupation?.id, "data-scientist");
    assert.strictEqual(q.occupation, null);
    assert.ok(q.skills.includes("machine learning"));
  });

  // ─── SUITE 5: SALES, SOLUTIONS & ACCOUNT MANAGEMENT ────────────────────────
  console.log("[Suite 5] Testing Sales, Solutions & Account Management...");

  trackTest("account executive -> Account Executive", () => {
    const q = parseQueryIntent("account executive");
    assert.strictEqual(q.occupation?.id, "account-executive");
    assert.strictEqual(q.profession?.id, "sales-solutions");
  });

  trackTest("account manager -> Account Manager", () => {
    const q = parseQueryIntent("account manager");
    assert.strictEqual(q.occupation?.id, "account-manager");
    assert.strictEqual(q.profession?.id, "sales-solutions");
  });

  trackTest("business development representative -> BDR/SDR", () => {
    const q = parseQueryIntent("business development representative");
    assert.strictEqual(q.occupation?.id, "bdr-sdr");
    assert.strictEqual(q.profession?.id, "sales-solutions");
  });

  trackTest("sales engineer -> Sales / Solutions Engineer", () => {
    const q = parseQueryIntent("sales engineer");
    assert.strictEqual(q.occupation?.id, "sales-solutions-engineer");
    assert.strictEqual(q.profession?.id, "sales-solutions");
    assert.notStrictEqual(q.occupation?.id, "software-engineer");
  });

  trackTest("solutions engineer -> Sales / Solutions Engineer", () => {
    const q = parseQueryIntent("solutions engineer");
    assert.strictEqual(q.occupation?.id, "sales-solutions-engineer");
    assert.strictEqual(q.profession?.id, "sales-solutions");
    assert.notStrictEqual(q.occupation?.id, "software-engineer");
  });

  trackTest("solutions architect -> Sales / Solutions Engineer (Solutions Architecture)", () => {
    const q = parseQueryIntent("solutions architect");
    assert.strictEqual(q.occupation?.id, "sales-solutions-engineer");
    assert.strictEqual(q.specialization, "Solutions Architecture");
    assert.strictEqual(q.profession?.id, "sales-solutions");
  });

  // ─── SUITE 6: PRODUCT & PROJECT MANAGEMENT ─────────────────────────────────
  console.log("[Suite 6] Testing Product & Project Management...");

  trackTest("product manager -> Product Manager", () => {
    const q = parseQueryIntent("product manager");
    assert.strictEqual(q.occupation?.id, "product-manager");
    assert.strictEqual(q.profession?.id, "product-project-management");
  });

  trackTest("project manager -> Project Manager", () => {
    const q = parseQueryIntent("project manager");
    assert.strictEqual(q.occupation?.id, "project-manager");
    assert.strictEqual(q.profession?.id, "product-project-management");
  });

  trackTest("program manager -> Project Manager (Program Management)", () => {
    const q = parseQueryIntent("program manager");
    assert.strictEqual(q.occupation?.id, "project-manager");
    assert.strictEqual(q.specialization, "Program Management");
    assert.strictEqual(q.profession?.id, "product-project-management");
  });

  trackTest("engineering manager -> Engineering Manager", () => {
    const q = parseQueryIntent("engineering manager");
    assert.strictEqual(q.occupation?.id, "engineering-manager");
    assert.strictEqual(q.profession?.id, "product-project-management");
  });

  trackTest("explicit manager compounds beat bare 'manager'", () => {
    assert.strictEqual(parseQueryIntent("manager").occupation, null);
    assert.strictEqual(parseQueryIntent("product manager").occupation?.id, "product-manager");
    assert.strictEqual(parseQueryIntent("project manager").occupation?.id, "project-manager");
    assert.strictEqual(parseQueryIntent("engineering manager").occupation?.id, "engineering-manager");
  });

  // ─── SUITE 7: DESIGN & CREATIVE ────────────────────────────────────────────
  console.log("[Suite 7] Testing Design & Creative...");

  trackTest("product designer -> Product / UI-UX Designer", () => {
    const q = parseQueryIntent("product designer");
    assert.strictEqual(q.occupation?.id, "product-ui-ux-designer");
    assert.strictEqual(q.profession?.id, "design-creative");
  });

  trackTest("ui designer -> Product / UI-UX Designer (UI Design)", () => {
    const q = parseQueryIntent("ui designer");
    assert.strictEqual(q.occupation?.id, "product-ui-ux-designer");
    assert.strictEqual(q.specialization, "UI Design");
    assert.strictEqual(q.profession?.id, "design-creative");
  });

  trackTest("ux designer -> Product / UI-UX Designer (UX Research)", () => {
    const q = parseQueryIntent("ux designer");
    assert.strictEqual(q.occupation?.id, "product-ui-ux-designer");
    assert.strictEqual(q.specialization, "UX Research");
    assert.strictEqual(q.profession?.id, "design-creative");
  });

  trackTest("graphic designer -> Graphic Designer", () => {
    const q = parseQueryIntent("graphic designer");
    assert.strictEqual(q.occupation?.id, "graphic-designer");
    assert.strictEqual(q.profession?.id, "design-creative");
  });

  // ─── SUITE 8: HR & FINANCE ─────────────────────────────────────────────────
  console.log("[Suite 8] Testing HR & Finance...");

  trackTest("recruiter -> Recruiter / Talent Partner", () => {
    const q = parseQueryIntent("recruiter");
    assert.strictEqual(q.occupation?.id, "recruiter");
    assert.strictEqual(q.profession?.id, "human-resources");
  });

  trackTest("talent acquisition specialist -> Recruiter / Talent Partner", () => {
    const q = parseQueryIntent("talent acquisition specialist");
    assert.strictEqual(q.occupation?.id, "recruiter");
    assert.strictEqual(q.profession?.id, "human-resources");
  });

  trackTest("talent partner -> Recruiter / Talent Partner", () => {
    const q = parseQueryIntent("talent partner");
    assert.strictEqual(q.occupation?.id, "recruiter");
    assert.strictEqual(q.profession?.id, "human-resources");
  });

  trackTest("hr manager -> HR Generalist / Manager", () => {
    const q = parseQueryIntent("hr manager");
    assert.strictEqual(q.occupation?.id, "hr-generalist");
    assert.strictEqual(q.profession?.id, "human-resources");
  });

  trackTest("financial analyst -> Financial Analyst", () => {
    const q = parseQueryIntent("financial analyst");
    assert.strictEqual(q.occupation?.id, "financial-analyst");
    assert.strictEqual(q.profession?.id, "finance-accounting");
    assert.notStrictEqual(q.occupation?.id, "data-analyst");
  });

  trackTest("accountant -> Accountant", () => {
    const q = parseQueryIntent("accountant");
    assert.strictEqual(q.occupation?.id, "accountant");
    assert.strictEqual(q.profession?.id, "finance-accounting");
  });

  // ─── SUITE 9: AMBIGUOUS BARE TOKENS ────────────────────────────────────────
  console.log("[Suite 9] Testing Ambiguous Bare Tokens Handling...");

  const standaloneTokens = [
    "engineer",
    "developer",
    "analyst",
    "manager",
    "executive",
    "associate",
    "architect",
    "consultant",
    "specialist",
  ];

  for (const token of standaloneTokens) {
    trackTest(`Bare token "${token}" must not claim an occupation`, () => {
      const res = parseQueryIntent(token);
      assert.strictEqual(
        res.occupation,
        null,
        `Bare standalone token "${token}" must NOT claim an occupation`
      );
    });
  }

  // ─── SUITE 10: HIGH-RISK COLLISIONS & NEGATIVE PATTERN GUARDS ───────────────
  console.log("[Suite 10] Testing High-Risk Collision & Negative Pattern Guards...");

  trackTest("executive assistant does not map to Account/HR Executive", () => {
    const q = parseQueryIntent("executive assistant");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("interior architect does not map to Solutions/Cloud Architect", () => {
    const q = parseQueryIntent("interior architect");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("accounting manager does not collide with Accountant or Engineering Manager", () => {
    const q = parseQueryIntent("accounting manager");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("sales manager does not collide with Sales Engineer or Engineering Manager", () => {
    const q = parseQueryIntent("sales manager");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("marketing manager resolves to Marketing Manager / Specialist", () => {
    const q = parseQueryIntent("marketing manager");
    assert.strictEqual(q.occupation?.id, "marketing-manager");
    assert.strictEqual(q.profession?.id, "operations-marketing-support");
  });

  trackTest("customer success manager does not hijack generic manager", () => {
    const q = parseQueryIntent("customer success manager");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("business analyst does not collide with generic analyst or data analyst", () => {
    const q = parseQueryIntent("business analyst");
    assert.strictEqual(q.occupation?.id, "business-analyst");
    assert.strictEqual(q.profession?.id, "operations-marketing-support");
  });

  trackTest("research analyst does not hijack data analyst or financial analyst", () => {
    const q = parseQueryIntent("research analyst");
    assert.strictEqual(q.occupation, null);
  });

  trackTest("security analyst resolves to Security Analyst", () => {
    const q = parseQueryIntent("security analyst");
    assert.strictEqual(q.occupation?.id, "security-analyst");
    assert.strictEqual(q.profession?.id, "cybersecurity");
  });

  // ─── SUITE 11: TITLE STACKING ──────────────────────────────────────────────
  console.log("[Suite 11] Testing Title Stacking & Skill Decomposition...");

  trackTest("senior java full stack developer", () => {
    const q = parseQueryIntent("senior java full stack developer");
    assert.strictEqual(q.occupation?.id, "fullstack-engineer");
    assert.strictEqual(q.seniority, "Senior");
    assert.ok(q.skills.includes("java"));
  });

  trackTest("react frontend engineer", () => {
    const q = parseQueryIntent("react frontend engineer");
    assert.strictEqual(q.occupation?.id, "frontend-engineer");
    assert.ok(q.skills.includes("react"));
  });

  trackTest("python backend developer", () => {
    const q = parseQueryIntent("python backend developer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.ok(q.skills.includes("python"));
  });

  trackTest("node.js backend engineer", () => {
    const q = parseQueryIntent("node.js backend engineer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.ok(q.skills.includes("node.js") || q.skills.includes("javascript"));
  });

  trackTest("aws devops engineer", () => {
    const q = parseQueryIntent("aws devops engineer");
    assert.strictEqual(q.occupation?.id, "devops-engineer");
    assert.ok(q.skills.includes("aws"));
  });

  trackTest("flutter mobile developer", () => {
    const q = parseQueryIntent("flutter mobile developer");
    assert.strictEqual(q.occupation?.id, "mobile-engineer");
    assert.ok(q.skills.includes("flutter"));
  });

  trackTest("machine learning engineer python", () => {
    const q = parseQueryIntent("machine learning engineer python");
    assert.strictEqual(q.occupation?.id, "machine-learning-engineer");
    assert.ok(q.skills.includes("python"));
  });

  trackTest("mern stack developer", () => {
    const q = parseQueryIntent("mern stack developer");
    assert.strictEqual(q.occupation?.id, "fullstack-engineer");
    assert.strictEqual(q.specialization, "MERN Stack");
  });

  // ─── SUITE 12: SENIORITY SEPARATION ────────────────────────────────────────
  console.log("[Suite 12] Testing Seniority Separation...");

  trackTest("senior software engineer -> Senior Software Engineer", () => {
    const q = parseQueryIntent("senior software engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.seniority, "Senior");
  });

  trackTest("staff software engineer -> Leadership Software Engineer", () => {
    const q = parseQueryIntent("staff software engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.seniority, "Leadership");
  });

  trackTest("principal software engineer -> Leadership Software Engineer", () => {
    const q = parseQueryIntent("principal software engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.seniority, "Leadership");
  });

  trackTest("lead backend engineer -> Leadership Backend Engineer", () => {
    const q = parseQueryIntent("lead backend engineer");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.strictEqual(q.seniority, "Leadership");
  });

  trackTest("junior frontend developer -> Early Career Frontend Engineer", () => {
    const q = parseQueryIntent("junior frontend developer");
    assert.strictEqual(q.occupation?.id, "frontend-engineer");
    assert.strictEqual(q.seniority, "Early Career");
  });

  // ─── SUITE 13: MULTI-DIMENSION QUERY DECOMPOSITION ─────────────────────────
  console.log("[Suite 13] Testing Multi-Dimension Query Decomposition...");

  trackTest("senior backend engineer python in Bangalore remote", () => {
    const q = parseQueryIntent("senior backend engineer python in Bangalore remote");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
    assert.strictEqual(q.seniority, "Senior");
    assert.strictEqual(q.workMode, "remote");
    assert.strictEqual(q.location, "Bengaluru, Karnataka, India");
    assert.ok(q.skills.includes("python"));
    assert.ok(!q.residualTerms.includes("senior"));
    assert.ok(!q.residualTerms.includes("bangalore"));
    assert.ok(!q.residualTerms.includes("remote"));
  });

  trackTest("frontend developer react full-time in Mumbai", () => {
    const q = parseQueryIntent("frontend developer react full-time in Mumbai");
    assert.strictEqual(q.occupation?.id, "frontend-engineer");
    assert.strictEqual(q.employmentType, "full-time");
    assert.strictEqual(q.location, "Mumbai, Maharashtra, India");
    assert.ok(q.skills.includes("react"));
    assert.ok(!q.residualTerms.includes("mumbai"));
  });

  trackTest("data scientist machine learning remote", () => {
    const q = parseQueryIntent("data scientist machine learning remote");
    assert.strictEqual(q.occupation?.id, "data-scientist");
    assert.strictEqual(q.profession?.id, "data-ai");
    assert.strictEqual(q.workMode, "remote");
    assert.ok(q.skills.includes("machine learning"));
  });

  trackTest("junior accountant in Delhi", () => {
    const q = parseQueryIntent("junior accountant in Delhi");
    assert.strictEqual(q.occupation?.id, "accountant");
    assert.strictEqual(q.profession?.id, "finance-accounting");
    assert.strictEqual(q.seniority, "Early Career");
    assert.strictEqual(q.location, "Delhi, India");
  });

  trackTest("senior product manager remote contract", () => {
    const q = parseQueryIntent("senior product manager remote contract");
    assert.strictEqual(q.occupation?.id, "product-manager");
    assert.strictEqual(q.profession?.id, "product-project-management");
    assert.strictEqual(q.seniority, "Senior");
    assert.strictEqual(q.workMode, "remote");
    assert.strictEqual(q.employmentType, "contract");
  });

  // ─── SUITE 14: 25 CANONICAL DISCOVERY QUERIES (Regression Guard) ───────────
  console.log("[Suite 14] Testing 25 Canonical Discovery Queries...");

  const discoveryQueries: Array<{
    query: string;
    expectedOccId: string | null;
    expectedProfId?: string;
    expectedSpecialization?: string;
    expectedSeniority?: string;
    expectedSkill?: string;
  }> = [
    { query: "senior backend python engineer", expectedOccId: "backend-engineer", expectedProfId: "software-engineering", expectedSeniority: "Senior", expectedSkill: "python" },
    { query: "frontend react developer", expectedOccId: "frontend-engineer", expectedSkill: "react" },
    { query: "full stack javascript developer", expectedOccId: "fullstack-engineer", expectedSkill: "javascript" },
    { query: "data scientist python", expectedOccId: "data-scientist", expectedProfId: "data-ai", expectedSkill: "python" },
    { query: "machine learning engineer", expectedOccId: "machine-learning-engineer", expectedProfId: "data-ai" },
    { query: "AI engineer", expectedOccId: "machine-learning-engineer", expectedSpecialization: "Generative AI / LLM" },
    { query: "business analyst", expectedOccId: "business-analyst", expectedProfId: "operations-marketing-support" },
    { query: "financial analyst", expectedOccId: "financial-analyst", expectedProfId: "finance-accounting" },
    { query: "sales engineer", expectedOccId: "sales-solutions-engineer", expectedProfId: "sales-solutions" },
    { query: "account executive", expectedOccId: "account-executive", expectedProfId: "sales-solutions" },
    { query: "product manager", expectedOccId: "product-manager", expectedProfId: "product-project-management" },
    { query: "project manager", expectedOccId: "project-manager", expectedProfId: "product-project-management" },
    { query: "senior software engineer", expectedOccId: "software-engineer", expectedSeniority: "Senior" },
    { query: "associate software engineer", expectedOccId: "software-engineer", expectedSeniority: "Early Career" },
    { query: "HR executive", expectedOccId: "hr-generalist", expectedProfId: "human-resources" },
    { query: "executive assistant", expectedOccId: null },
    { query: "cloud devops engineer", expectedOccId: "devops-engineer", expectedProfId: "infrastructure-cloud-devops" },
    { query: "security analyst", expectedOccId: "security-analyst", expectedProfId: "cybersecurity" },
    { query: "mobile developer", expectedOccId: "mobile-engineer" },
    { query: "MERN stack developer", expectedOccId: "fullstack-engineer", expectedSpecialization: "MERN Stack" },
    { query: "Java developer", expectedOccId: "backend-engineer", expectedSkill: "java" },
    { query: "Python developer", expectedOccId: "backend-engineer", expectedSkill: "python" },
    { query: "React developer", expectedOccId: "frontend-engineer", expectedSkill: "react" },
    { query: "Flutter developer", expectedOccId: "mobile-engineer", expectedSkill: "flutter" },
    { query: "Solutions Architect", expectedOccId: "sales-solutions-engineer", expectedSpecialization: "Solutions Architecture" },
  ];

  for (const item of discoveryQueries) {
    trackTest(`Canonical Discovery Query: "${item.query}"`, () => {
      const res = parseQueryIntent(item.query);
      if (item.expectedOccId === null) {
        assert.strictEqual(res.occupation, null, `Expected null occupation for "${item.query}"`);
      } else {
        assert.strictEqual(res.occupation?.id, item.expectedOccId, `Expected occupation "${item.expectedOccId}" for "${item.query}"`);
        if (item.expectedProfId) {
          assert.strictEqual(res.profession?.id, item.expectedProfId, `Expected profession "${item.expectedProfId}" for "${item.query}"`);
        }
        if (item.expectedSpecialization) {
          assert.strictEqual(res.specialization, item.expectedSpecialization, `Expected specialization "${item.expectedSpecialization}" for "${item.query}"`);
        }
        if (item.expectedSeniority) {
          assert.strictEqual(res.seniority, item.expectedSeniority, `Expected seniority "${item.expectedSeniority}" for "${item.query}"`);
        }
        if (item.expectedSkill) {
          assert.ok(res.skills.includes(item.expectedSkill), `Expected skill "${item.expectedSkill}" in [${res.skills.join(", ")}] for "${item.query}"`);
        }
      }
    });
  }

  // ─── SUITE 15: PHASE 4C ALIASES, MULTI-OCCUPATION & STOP-WORDS ─────────────
  console.log("[Suite 15] Testing Phase 4C Aliases, Multi-Occupation & Stop-Words...");

  trackTest("staff engineer -> Software Engineer (Leadership)", () => {
    const q = parseQueryIntent("staff engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
    assert.strictEqual(q.seniority, "Leadership");
  });

  trackTest("principal engineer -> Software Engineer (Leadership)", () => {
    const q = parseQueryIntent("principal engineer");
    assert.strictEqual(q.occupation?.id, "software-engineer");
    assert.strictEqual(q.profession?.id, "software-engineering");
    assert.strictEqual(q.seniority, "Leadership");
  });

  trackTest("machine learning specialist -> Machine Learning Engineer", () => {
    const q = parseQueryIntent("machine learning specialist");
    assert.strictEqual(q.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(q.profession?.id, "data-ai");
    assert.ok(q.skills.includes("machine learning"));
  });

  trackTest("ai specialist & genai specialist -> Machine Learning Engineer", () => {
    const q1 = parseQueryIntent("ai specialist");
    assert.strictEqual(q1.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(q1.specialization, "Generative AI / LLM");

    const q2 = parseQueryIntent("genai specialist");
    assert.strictEqual(q2.occupation?.id, "machine-learning-engineer");
    assert.strictEqual(q2.specialization, "Generative AI / LLM");
  });

  trackTest("talent acquisition partner -> Recruiter", () => {
    const q = parseQueryIntent("talent acquisition partner");
    assert.strictEqual(q.occupation?.id, "recruiter");
    assert.strictEqual(q.profession?.id, "human-resources");
  });

  trackTest("bookkeeper & bookkeeping -> Accountant", () => {
    const q1 = parseQueryIntent("bookkeeper");
    assert.strictEqual(q1.occupation?.id, "accountant");
    assert.strictEqual(q1.profession?.id, "finance-accounting");

    const q2 = parseQueryIntent("bookkeeping");
    assert.strictEqual(q2.occupation?.id, "accountant");
    assert.strictEqual(q2.profession?.id, "finance-accounting");
  });

  trackTest("api engineer & server engineer -> Backend Engineer", () => {
    const q1 = parseQueryIntent("api engineer");
    assert.strictEqual(q1.occupation?.id, "backend-engineer");
    assert.strictEqual(q1.profession?.id, "software-engineering");

    const q2 = parseQueryIntent("server engineer");
    assert.strictEqual(q2.occupation?.id, "backend-engineer");
    assert.strictEqual(q2.profession?.id, "software-engineering");
  });

  trackTest("analytics engineer -> Data Engineer", () => {
    const q = parseQueryIntent("analytics engineer");
    assert.strictEqual(q.occupation?.id, "data-engineer");
    assert.strictEqual(q.profession?.id, "data-ai");
  });

  trackTest("stop-words stripped from residual terms", () => {
    const q = parseQueryIntent("python developer with 3 years experience");
    assert.strictEqual(q.occupation?.id, "backend-engineer");
    assert.ok(!q.residualTerms.includes("with"), "Should not contain 'with'");
    assert.ok(!q.residualTerms.includes("years"), "Should not contain 'years'");
    assert.ok(!q.residualTerms.includes("experience"), "Should not contain 'experience'");
  });

  trackTest("multi-occupation parsing: backend or full stack engineer", () => {
    const q = parseQueryIntent("backend or full stack engineer");
    assert.ok(q.occupations.length >= 2, `Expected >= 2 occupations, got ${q.occupations.length}`);
    const occIds = q.occupations.map((o) => o.id);
    assert.ok(occIds.includes("backend-engineer"));
    assert.ok(occIds.includes("fullstack-engineer"));
    assert.strictEqual(q.occupation !== null, true);
  });

  trackTest("multi-occupation parsing: data analyst or business analyst", () => {
    const q = parseQueryIntent("data analyst or business analyst");
    assert.strictEqual(q.occupations.length, 2);
    const occIds = q.occupations.map((o) => o.id);
    assert.ok(occIds.includes("data-analyst"));
    assert.ok(occIds.includes("business-analyst"));
  });

  console.log("============================================================");
  console.log(`ALL ${totalTestCases} TAXONOMY HARDENED TESTS PASSED (100% GREEN)`);
  console.log("============================================================");
}

runTaxonomyHardenedTests().catch((err) => {
  console.error("❌ Taxonomy Unit Tests FAILED:", err);
  process.exit(1);
});
