/**
 * Query-Aware Semantic Relevance & Ranking Engine
 * GoHyred Phase 3C — Production Implementation
 *
 * Implements the frozen Phase 3B deterministic scoring model:
 *   S_query = clamp(W_occ + W_spec + W_skills + W_sen + W_emp + W_mode + W_res - P_mismatch, 0, 100)
 *   FinalScore = clamp(S_query + round(S_profile * 0.15), 0, 100)  [when explicit query exists]
 *   FinalScore = S_profile                                          [when query is absent]
 *
 * Pure, deterministic TypeScript logic — O(N) bounded complexity, zero DB/AI overhead.
 */

import {
  ParsedQueryIntent,
  Profession,
  Occupation,
  OccupationId,
  ProfessionId,
} from "./types";
import { PROFESSIONS } from "./professions";
import { OCCUPATIONS, SORTED_OCCUPATION_ALIASES } from "./occupations";
import { classifyCareerStage, CareerStage } from "@/lib/career-stage";
import { extractExperienceRequirements } from "@/lib/experience-extractor";
import { classifyEmploymentType, StandardEmploymentType } from "@/lib/utils/classifyEmploymentType";
import { classifyJobDepartment, Department } from "@/lib/departments";
import { isTermInText } from "@/lib/relevance";

// ─── Interfaces ───────────────────────────────────────────────────────────────

export interface RelevanceJobCandidate {
  id?: string;
  title?: string | null;
  company?: string | null;
  skills?: string[] | null;
  description?: string | null;
  requirements?: string[] | null;
  experience?: string | null;
  experienceLevel?: string | null;
  type?: string | null;
  jobType?: string | null;
  isRemote?: boolean | null;
  location?: string | null;
  locationType?: string | null;
  city?: string | null;
  country?: string | null;
  department?: string | null;
  category?: string | null;
  postedAtDate?: Date | null;
}

export type OccupationMatchTier =
  | "TIER_A_CANONICAL"
  | "TIER_B_ALIAS"
  | "TIER_C_SIBLING"
  | "TIER_D_PROFESSION"
  | "TIER_E_NONE";

export type SeniorityMatchLevel =
  | "EXACT"
  | "ADJACENT"
  | "FAR"
  | "INCOMPATIBLE"
  | "NEUTRAL";

export interface QueryRelevanceBreakdown {
  occupationTier: OccupationMatchTier;
  occupationScore: number;
  specializationScore: number;
  matchedSpecialization: string | null;
  matchedQuerySkills: string[];
  skillScore: number;
  seniorityMatch: SeniorityMatchLevel;
  seniorityScore: number;
  employmentScore: number;
  workModeScore: number;
  residualScore: number;
  mismatchPenalty: number;
  mismatchReasons: string[];
}

export interface QueryRelevanceResult {
  queryRelevanceScore: number;
  breakdown: QueryRelevanceBreakdown;
  hasExplicitQuery: boolean;
}

export interface FinalRelevanceResult {
  finalScore: number;
  queryRelevanceScore: number;
  profileSuitabilityScore: number;
  profileBonus: number;
  breakdown: QueryRelevanceBreakdown;
}

// ─── Collision Tables ─────────────────────────────────────────────────────────

/**
 * Direct conflicting occupation pairs where candidate role is an opposite or
 * confusingly named conflicting discipline within tech/product/sales.
 */
const DIRECT_ROLE_COLLISIONS: Partial<Record<OccupationId, Array<{ conflictId: OccupationId; penalty: number; reason: string }>>> = {
  "frontend-engineer": [
    { conflictId: "backend-engineer", penalty: 20, reason: "Frontend query vs Backend role" },
    { conflictId: "sales-solutions-engineer", penalty: 20, reason: "Frontend query vs Sales Engineer role" },
  ],
  "backend-engineer": [
    { conflictId: "frontend-engineer", penalty: 20, reason: "Backend query vs Frontend role" },
    { conflictId: "sales-solutions-engineer", penalty: 20, reason: "Backend query vs Sales Engineer role" },
  ],
  "product-manager": [
    { conflictId: "project-manager", penalty: 15, reason: "Product Manager query vs Project Manager role" },
    { conflictId: "account-manager", penalty: 20, reason: "Product Manager query vs Account Manager role" },
  ],
  "project-manager": [
    { conflictId: "product-manager", penalty: 15, reason: "Project Manager query vs Product Manager role" },
  ],
  "software-engineer": [
    { conflictId: "sales-solutions-engineer", penalty: 20, reason: "Software Engineer query vs Sales Engineer role" },
    { conflictId: "recruiter", penalty: 25, reason: "Software Engineer query vs Recruiter role" },
  ],
  "account-executive": [
    { conflictId: "marketing-manager", penalty: 20, reason: "Sales AE query vs Marketing Manager role" },
  ],
  "financial-analyst": [
    { conflictId: "data-analyst", penalty: 10, reason: "Financial Analyst query vs pure Data Analyst role" },
    { conflictId: "software-engineer", penalty: 25, reason: "Financial Analyst query vs Software Engineer role" },
  ],
};

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ─── Specialization Keywords ───────────────────────────────────────────────────

const SPECIALIZATION_KEYWORDS: Record<string, string[]> = {
  "ios": ["ios", "swift", "swiftui", "xcode", "objective-c"],
  "ios mobile": ["ios", "swift", "swiftui", "xcode", "objective-c"],
  "android": ["android", "kotlin", "android sdk", "android studio"],
  "android mobile": ["android", "kotlin", "android sdk", "android studio"],
  "react": ["react", "react native", "reactjs", "react.js"],
  "react frontend": ["react", "react native", "reactjs", "react.js"],
  "angular frontend": ["angular", "angularjs", "typescript"],
  "vue frontend": ["vue", "vue.js", "vuejs"],
  "java backend": ["java", "spring", "spring boot"],
  "python backend": ["python", "django", "flask", "fastapi"],
  "node.js backend": ["node", "node.js", "nodejs", "express"],
  "golang backend": ["go", "golang"],
  "php/laravel backend": ["php", "laravel"],
  "mern stack": ["mern", "mongodb", "express", "react", "node"],
  "flutter": ["flutter", "dart"],
  "flutter mobile": ["flutter", "dart"],
  "genai": ["genai", "generative ai", "llm", "large language model", "rag", "langchain", "prompt engineering"],
  "nlp": ["nlp", "natural language processing", "bert", "gpt", "text mining"],
  "computer-vision": ["computer vision", "opencv", "image processing", "yolo"],
  "computer vision": ["computer vision", "opencv", "image processing", "yolo"],
  "qa-automation": ["automation", "selenium", "cypress", "playwright", "test automation"],
  "qa automation": ["automation", "selenium", "cypress", "playwright", "test automation"],
  "ux-research": ["ux research", "user research", "usability testing", "user interviews"],
  "ux research": ["ux research", "user research", "usability testing", "user interviews"],
  "visual-design": ["visual design", "ui design", "design system", "graphic design"],
  "visual design": ["visual design", "ui design", "design system", "graphic design"],
  "ui design": ["visual design", "ui design", "design system", "ui designer"],
  "payments": ["payments", "payment gateway", "billing", "fintech", "checkout"],
  "security": ["security", "infosec", "soc", "penetration testing", "cybersecurity"],
};

// ─── Core Query Relevance Evaluation ───────────────────────────────────────────

/**
 * Calculates deterministic Query Relevance score (0 - 100) for a job candidate
 * based on structured ParsedQueryIntent.
 */
export function calculateQueryRelevance(
  job: RelevanceJobCandidate,
  intent: ParsedQueryIntent | null | undefined
): QueryRelevanceResult {
  const rawQuery = (intent?.rawQuery || "").trim();
  const hasExplicitQuery = rawQuery.length > 0;

  if (!hasExplicitQuery || !intent) {
    return {
      queryRelevanceScore: 0,
      breakdown: {
        occupationTier: "TIER_E_NONE",
        occupationScore: 0,
        specializationScore: 0,
        matchedSpecialization: null,
        matchedQuerySkills: [],
        skillScore: 0,
        seniorityMatch: "NEUTRAL",
        seniorityScore: 0,
        employmentScore: 0,
        workModeScore: 0,
        residualScore: 0,
        mismatchPenalty: 0,
        mismatchReasons: [],
      },
      hasExplicitQuery: false,
    };
  }

  const titleText = (job.title || "").toLowerCase();
  const descRaw = (job.description || "") + " " + (job.requirements || []).join(" ");
  const descText = descRaw.toLowerCase();
  const explicitSkills = (job.skills || []).map((s) => s.toLowerCase().trim()).filter(Boolean);

  const mismatchReasons: string[] = [];
  let mismatchPenalty = 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Occupation & Profession Scoring (W_occ: 0, 10, 20, 35, 40)
  // ─────────────────────────────────────────────────────────────────────────────
  let occupationTier: OccupationMatchTier = "TIER_E_NONE";
  let occupationScore = 0;
  let jobResolvedOccId: OccupationId | null = null;

  // Identify candidate job's occupation by title
  for (const aliasItem of SORTED_OCCUPATION_ALIASES) {
    const pattern = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(aliasItem.alias)}(?:$|[^a-zA-Z0-9_])`, "i");
    if (pattern.test(titleText)) {
      jobResolvedOccId = aliasItem.occupationId;
      break;
    }
  }

  const requestedOccupations: Occupation[] =
    intent.occupations && intent.occupations.length > 0
      ? intent.occupations
      : intent.occupation
      ? [intent.occupation]
      : [];

  if (requestedOccupations.length > 0) {
    let bestScore = 0;
    let bestTier: OccupationMatchTier = "TIER_E_NONE";

    for (const queryOcc of requestedOccupations) {
      const queryOccId = queryOcc.id;
      const queryProfId = queryOcc.professionId;

      const collisions = DIRECT_ROLE_COLLISIONS[queryOccId];
      const hasDomainContext =
        (queryOccId === "financial-analyst" && (titleText.includes("financial") || titleText.includes("finance"))) ||
        (queryProfId === "finance-accounting" && (titleText.includes("financial") || titleText.includes("finance")));

      const isDirectCollision = Boolean(
        collisions &&
        jobResolvedOccId &&
        !hasDomainContext &&
        collisions.some((c) => c.conflictId === jobResolvedOccId)
      );

      let currentTier: OccupationMatchTier = "TIER_E_NONE";
      let currentScore = 0;

      if (jobResolvedOccId === queryOccId) {
        // Check if exact canonical title vs alias
        const canonPattern = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(queryOcc.canonicalTitle.toLowerCase())}(?:$|[^a-zA-Z0-9_])`, "i");
        if (canonPattern.test(titleText) || titleText.includes(queryOcc.name.toLowerCase())) {
          currentTier = "TIER_A_CANONICAL";
          currentScore = 40;
        } else {
          currentTier = "TIER_B_ALIAS";
          currentScore = 35;
        }
      } else if (isDirectCollision) {
        // Direct conflicting role (e.g. Frontend vs Backend) is an opposite role, not a sibling
        currentTier = "TIER_E_NONE";
        currentScore = 0;
      } else if (jobResolvedOccId && OCCUPATIONS[jobResolvedOccId]?.professionId === queryProfId) {
        // Same-profession sibling (e.g. Full Stack or Software Engineer for Backend query)
        currentTier = "TIER_C_SIBLING";
        currentScore = 20;
      } else if (hasDomainContext) {
        // Cross-functional domain context role (e.g. Data Analyst — Financial Services)
        currentTier = "TIER_D_PROFESSION";
        currentScore = 10;
      } else {
        // Check profession level fallback
        const jobDept = job.department || classifyJobDepartment(job.title || "", job.skills || [], job.category);
        const queryDept = queryOcc.professionId ? PROFESSIONS[queryOcc.professionId]?.departmentCode : undefined;
        if (queryDept && jobDept === queryDept) {
          currentTier = "TIER_D_PROFESSION";
          currentScore = 10;
        } else {
          currentTier = "TIER_E_NONE";
          currentScore = 0;
        }
      }

      if (currentScore > bestScore || (currentScore === bestScore && bestTier === "TIER_E_NONE")) {
        bestScore = currentScore;
        bestTier = currentTier;
      }
    }

    occupationScore = bestScore;
    occupationTier = bestTier;
  } else if (intent.profession) {
    // Query had profession but no specific occupation (e.g. "software engineering", "cybersecurity")
    const jobDept = job.department || classifyJobDepartment(job.title || "", job.skills || [], job.category);
    if (intent.profession.departmentCode && jobDept === intent.profession.departmentCode) {
      occupationTier = "TIER_D_PROFESSION";
      occupationScore = 10;
    } else {
      occupationTier = "TIER_E_NONE";
      occupationScore = 0;
    }
  } else {
    // Generic query with no resolved taxonomy
    occupationTier = "TIER_E_NONE";
    occupationScore = 0;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Specialization Scoring (W_spec: max 10)
  // ─────────────────────────────────────────────────────────────────────────────
  let specializationScore = 0;
  let matchedSpecialization: string | null = null;

  if (intent.specialization) {
    const specLower = intent.specialization.toLowerCase();
    const keywords = SPECIALIZATION_KEYWORDS[specLower] || [specLower];
    const specWords = specLower.split(/[\s\-()]+/).filter((w) => w.length > 2 && w !== "development" && w !== "mobile" && w !== "frontend" && w !== "backend");
    const allKeywords = Array.from(new Set([...keywords, specLower, ...specWords]));

    const inTitle = allKeywords.some((kw) => {
      const p = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(kw)}(?:$|[^a-zA-Z0-9_])`, "i");
      return p.test(titleText);
    });

    if (inTitle) {
      specializationScore = 10;
      matchedSpecialization = intent.specialization;
    } else {
      const inSkills = explicitSkills.some((s) => allKeywords.some((kw) => s === kw || s.includes(kw)));
      if (inSkills) {
        specializationScore = 5;
        matchedSpecialization = intent.specialization;
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Query Skills Scoring (W_skills: max 25)
  // ─────────────────────────────────────────────────────────────────────────────
  const matchedQuerySkills: string[] = [];
  let rawSkillsScore = 0;

  if (intent.skills && intent.skills.length > 0) {
    for (const rawSkill of intent.skills) {
      const s = rawSkill.toLowerCase().trim();
      if (!s) continue;

      let skillMatched = false;

      // Title match: +15
      if (isTermInText(s, titleText, job.title || "", descRaw)) {
        rawSkillsScore += 15;
        matchedQuerySkills.push(rawSkill);
        skillMatched = true;
      }

      // Explicit skills match: +10 (if not already matched in title)
      if (!skillMatched && explicitSkills.some((tag) => isTermInText(s, tag, job.title || "", descRaw))) {
        rawSkillsScore += 10;
        matchedQuerySkills.push(rawSkill);
        skillMatched = true;
      }

      // Description match: +5 (if not already matched in title or explicit)
      if (!skillMatched && isTermInText(s, descText, job.title || "", descRaw)) {
        rawSkillsScore += 5;
        matchedQuerySkills.push(rawSkill);
      }
    }
  }

  const skillScore = Math.min(25, rawSkillsScore);

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. Seniority Alignment (W_sen: -10, 0, +5, +10)
  // ─────────────────────────────────────────────────────────────────────────────
  let seniorityMatch: SeniorityMatchLevel = "NEUTRAL";
  let seniorityScore = 0;

  if (intent.seniority) {
    const expResult = extractExperienceRequirements(job.title || "", job.description || "", job.requirements || []);
    const jobStage = classifyCareerStage(job.title || "", expResult, job.description || "");

    const querySeniority = intent.seniority;

    if (jobStage === querySeniority) {
      seniorityMatch = "EXACT";
      seniorityScore = 10;
    } else {
      // Evaluate adjacent vs incompatible levels
      if (querySeniority === "Senior") {
        if (jobStage === "Leadership" || jobStage === "Mid Level") {
          seniorityMatch = "ADJACENT";
          seniorityScore = 5;
        } else if (jobStage === "Fresher" || jobStage === "Internship") {
          seniorityMatch = "INCOMPATIBLE";
          seniorityScore = -10;
          mismatchReasons.push("Senior query vs Fresher/Intern role");
        } else {
          seniorityMatch = "FAR";
          seniorityScore = 0;
        }
      } else if (querySeniority === "Fresher" || querySeniority === "Internship") {
        if (jobStage === "Early Career" || (querySeniority === "Fresher" && jobStage === "Internship") || (querySeniority === "Internship" && jobStage === "Fresher")) {
          seniorityMatch = "ADJACENT";
          seniorityScore = 5;
        } else if (jobStage === "Senior" || jobStage === "Leadership") {
          seniorityMatch = "INCOMPATIBLE";
          seniorityScore = -10;
          mismatchReasons.push("Fresher query vs Senior/Leadership role");
        } else {
          seniorityMatch = "FAR";
          seniorityScore = 0;
        }
      } else if (querySeniority === "Early Career") {
        if (jobStage === "Fresher" || jobStage === "Mid Level") {
          seniorityMatch = "ADJACENT";
          seniorityScore = 5;
        } else if (jobStage === "Leadership") {
          seniorityMatch = "INCOMPATIBLE";
          seniorityScore = -10;
          mismatchReasons.push("Early Career query vs Leadership role");
        } else {
          seniorityMatch = "FAR";
          seniorityScore = 0;
        }
      } else if (querySeniority === "Leadership") {
        if (jobStage === "Senior") {
          seniorityMatch = "ADJACENT";
          seniorityScore = 5;
        } else if (jobStage === "Fresher" || jobStage === "Internship" || jobStage === "Early Career") {
          seniorityMatch = "INCOMPATIBLE";
          seniorityScore = -10;
          mismatchReasons.push("Leadership query vs Entry level role");
        } else {
          seniorityMatch = "FAR";
          seniorityScore = 0;
        }
      } else {
        // Mid Level or others
        if (jobStage === "Early Career" || jobStage === "Senior") {
          seniorityMatch = "ADJACENT";
          seniorityScore = 5;
        } else if (jobStage === "Internship") {
          seniorityMatch = "INCOMPATIBLE";
          seniorityScore = -10;
          mismatchReasons.push("Mid Level query vs Internship role");
        } else {
          seniorityMatch = "FAR";
          seniorityScore = 0;
        }
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Employment Type Scoring (W_emp: 0, 5)
  // ─────────────────────────────────────────────────────────────────────────────
  let employmentScore = 0;
  if (intent.employmentType) {
    const jobEmp = classifyEmploymentType({ title: job.title || "", rawType: job.type || job.jobType });
    if (jobEmp.standardType === intent.employmentType) {
      employmentScore = 5;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. Work Mode Scoring (W_mode: 0, 5)
  // ─────────────────────────────────────────────────────────────────────────────
  let workModeScore = 0;
  if (intent.workMode) {
    const locText = ((job.location || "") + " " + (job.locationType || "")).toLowerCase();
    if (intent.workMode === "remote" && (job.isRemote === true || locText.includes("remote") || job.locationType === "remote")) {
      workModeScore = 5;
    } else if (intent.workMode === "hybrid" && (locText.includes("hybrid") || job.locationType === "hybrid")) {
      workModeScore = 5;
    } else if (intent.workMode === "onsite" && (locText.includes("onsite") || locText.includes("on-site") || job.locationType === "onsite")) {
      workModeScore = 5;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 7. Residual Terms Scoring (W_res: max 5)
  // ─────────────────────────────────────────────────────────────────────────────
  let residualScore = 0;
  if (intent.residualTerms && intent.residualTerms.length > 0) {
    const residualPhrase = intent.residualTerms.join(" ").toLowerCase();
    const inTitle = intent.residualTerms.some((term) => {
      const p = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(term)}(?:$|[^a-zA-Z0-9_])`, "i");
      return p.test(titleText);
    });

    if (inTitle || titleText.includes(residualPhrase)) {
      residualScore = 5;
    } else {
      const inDesc = intent.residualTerms.some((term) => {
        const p = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(term)}(?:$|[^a-zA-Z0-9_])`, "i");
        return p.test(descText);
      });
      if (inDesc) {
        residualScore = 2;
      }
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 8. Mismatch Penalties (P_mismatch: up to -35)
  // ─────────────────────────────────────────────────────────────────────────────
  // A. Direct Role Collision
  if (requestedOccupations.length > 0 && jobResolvedOccId) {
    // Only apply collision penalty if the candidate role does not match ANY requested occupation as canonical/alias/sibling
    const isMatchedToAnyRequested = requestedOccupations.some(
      (occ) => jobResolvedOccId === occ.id
    );

    if (!isMatchedToAnyRequested) {
      for (const occ of requestedOccupations) {
        const collisions = DIRECT_ROLE_COLLISIONS[occ.id];
        if (collisions) {
          const hit = collisions.find((c) => c.conflictId === jobResolvedOccId);
          if (hit) {
            const hasDomainContextInTitle =
              occ.id === "financial-analyst" &&
              (titleText.includes("financial") || titleText.includes("finance"));

            if (!hasDomainContextInTitle) {
              mismatchPenalty += hit.penalty;
              mismatchReasons.push(hit.reason);
              break;
            }
          }
        }
      }
    }
  }

  // B. Cross-Profession Collision
  const requestedProfessions: Profession[] =
    intent.professions && intent.professions.length > 0
      ? intent.professions
      : intent.profession
      ? [intent.profession]
      : [];

  if (requestedProfessions.length > 0) {
    const jobDept = job.department || classifyJobDepartment(job.title || "", job.skills || [], job.category);
    const queryDeptCodes = new Set(requestedProfessions.map((p) => p.departmentCode).filter(Boolean));

    if (jobDept && jobDept !== "OTHER" && !queryDeptCodes.has(jobDept)) {
      // Cross-functional exception: Check if job title contains cross-functional context
      // (e.g. "Data Analyst — Financial Services" for Finance query, or "HR Analyst" for Data query)
      const isCrossFunctional =
        occupationTier === "TIER_D_PROFESSION" ||
        specializationScore > 0 ||
        requestedOccupations.some((occ) => titleText.includes(occ.name.toLowerCase()));

      if (!isCrossFunctional) {
        mismatchPenalty += 25;
        mismatchReasons.push(`Cross-profession collision: ${Array.from(queryDeptCodes).join(",")} query vs ${jobDept} job`);
      }
    }
  }

  // Total mismatch penalty capped at 35
  mismatchPenalty = Math.min(35, mismatchPenalty);

  // ─────────────────────────────────────────────────────────────────────────────
  // 9. Composite Query Relevance Score (0 - 100)
  // ─────────────────────────────────────────────────────────────────────────────
  const rawSum =
    occupationScore +
    specializationScore +
    skillScore +
    seniorityScore +
    employmentScore +
    workModeScore +
    residualScore -
    mismatchPenalty;

  const queryRelevanceScore = Math.min(100, Math.max(0, Math.round(rawSum)));

  return {
    queryRelevanceScore,
    breakdown: {
      occupationTier,
      occupationScore,
      specializationScore,
      matchedSpecialization,
      matchedQuerySkills,
      skillScore,
      seniorityMatch,
      seniorityScore,
      employmentScore,
      workModeScore,
      residualScore,
      mismatchPenalty,
      mismatchReasons,
    },
    hasExplicitQuery: true,
  };
}

// ─── Final Combined Score Evaluation ───────────────────────────────────────────

/**
 * Combines Query Relevance with Profile Suitability according to the frozen Phase 3B model:
 *   - If explicit query exists: FinalScore = clamp(S_query + round(S_profile * 0.15), 0, 100)
 *   - If no explicit query: FinalScore = S_profile
 */
export function calculateFinalRelevance(
  queryRelevance: QueryRelevanceResult,
  profileSuitabilityScore: number
): FinalRelevanceResult {
  const boundedProfileSuitability = Math.min(100, Math.max(0, Math.round(profileSuitabilityScore || 0)));

  if (!queryRelevance.hasExplicitQuery) {
    return {
      finalScore: boundedProfileSuitability,
      queryRelevanceScore: 0,
      profileSuitabilityScore: boundedProfileSuitability,
      profileBonus: 0,
      breakdown: queryRelevance.breakdown,
    };
  }

  const profileBonus = Math.min(15, Math.max(0, Math.round(boundedProfileSuitability * 0.15)));
  const finalRaw = queryRelevance.queryRelevanceScore + profileBonus;
  const finalScore = Math.min(100, Math.max(0, Math.round(finalRaw)));

  return {
    finalScore,
    queryRelevanceScore: queryRelevance.queryRelevanceScore,
    profileSuitabilityScore: boundedProfileSuitability,
    profileBonus,
    breakdown: queryRelevance.breakdown,
  };
}
