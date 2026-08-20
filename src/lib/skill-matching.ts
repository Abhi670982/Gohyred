/**
 * Comprehensive Skill Matching Engine
 * 
 * Builds a structured user profile and scores jobs using:
 *   Required Skills       → 40%
 *   Semantic Skill Match  → 25%
 *   Role Relevance        → 15%
 *   Experience Match      → 10%
 *   Preferred Skills      → 10%
 * 
 * Handles skill categories: exact, equivalent, related, unrelated.
 * Understands semantic relationships (React ↔ ReactJS, Node.js → Express.js).
 * Avoids fake high scores — a realistic 64% is better than a fake 94%.
 */

import { normalizeSkillName, normalizeSkillsList } from "./skills-normalizer";
import { extractExperienceRequirements } from "./experience-extractor";
import { classifyCareerStage } from "./career-stage";

// ─── Types ───────────────────────────────────────────────────────────────────

export type SkillMatchType = "exact" | "equivalent" | "related" | "unrelated";

export interface UserSkillMatch {
  skill: string;
  type: SkillMatchType;
  confidence: number; // 0-1
}

export interface MatchedSkill {
  jobSkill: string;
  userSkill: string;
  type: SkillMatchType;
}

export interface JobMatchResult {
  jobId: string;
  overallScore: number;       // 0-100
  skillScore: number;         // 0-100 — weighted skill coverage
  semanticScore: number;      // 0-100 — semantic/alias matches
  roleScore: number;          // 0-100 — title/role relevance
  experienceScore: number;    // 0-100 — experience compatibility
  preferredScore: number;     // 0-100 — preferred/optional skill coverage
  matchedSkills: MatchedSkill[];
  relatedSkills: Array<{ userSkill: string; jobSkill: string; relationship: string }>;
  missingRequiredSkills: string[];
  missingPreferredSkills: string[];
  totalJobSkills: number;
  matchedCount: number;
  reason: string;
}

export interface UserProfile {
  skills: string[];
  experienceYears: number;
  careerStage: string;
  projects: Array<{ name: string; tech: string[] }>;
  suggestedRoles: string[];
  resumeCategory: string;
  resumeSummary: string;
}

// ─── Related Skills Map (semantic relationships, NOT aliases) ────────────────

const RELATED_SKILLS_MAP: Record<string, string[]> = {
  "react": ["next.js", "nextjs", "react native", "remix", "gatsby"],
  "next.js": ["react", "reactjs", "remix", "vercel"],
  "node.js": ["express.js", "expressjs", "fastify", "nestjs", "koa"],
  "express.js": ["node.js", "nodejs", "fastify", "nestjs"],
  "javascript": ["typescript", "node.js", "react", "vue.js", "angular"],
  "typescript": ["javascript", "node.js", "react", "angular"],
  "python": ["django", "flask", "fastapi", "pandas", "numpy"],
  "django": ["python", "rest framework", "postgresql"],
  "flask": ["python", "fastapi"],
  "fastapi": ["python", "flask", "django"],
  "java": ["spring", "spring boot", "hibernate", "maven"],
  "spring boot": ["java", "hibernate", "microservices", "rest api"],
  "c++": ["c", "cmake", "boost"],
  "c#": [".net", "dotnet", "asp.net"],
  ".net": ["c#", "asp.net", "entity framework"],
  "mongodb": ["mongoose", "node.js", "express.js"],
  "postgresql": ["sql", "django", "prisma", "typeorm"],
  "mysql": ["sql", "php", "laravel"],
  "sql": ["postgresql", "mysql", "mssql", "database"],
  "docker": ["kubernetes", "ci/cd", "devops"],
  "kubernetes": ["docker", "helm", "devops", "aws"],
  "aws": ["cloud", "lambda", "s3", "ec2", "docker"],

  "vue.js": ["nuxt.js", "vuex", "pinia"],
  "angular": ["typescript", "rxjs", "ngrx"],
  "flutter": ["dart", "firebase"],
  "swift": ["ios", "xcode", "uikit", "swiftui"],
  "kotlin": ["android", "spring boot", "java"],
  "golang": ["docker", "kubernetes", "microservices"],
  "rust": ["systems programming", "wasm", "webassembly"],
  "tailwind css": ["css", "html", "frontend"],
  "html": ["css", "javascript", "frontend"],
  "css": ["html", "sass", "tailwind css", "frontend"],
  "git": ["github", "gitlab", "bitbucket", "ci/cd"],
  "graphql": ["apollo", "node.js", "react", "rest api"],
  "redux": ["react", "javascript", "typescript"],
  "firebase": ["google cloud", "react", "flutter", "angular"],
  "laravel": ["php", "mysql", "blade"],
  "ruby on rails": ["ruby", "postgresql", "redis"],
  "machine learning": ["python", "tensorflow", "pytorch", "scikit-learn"],
  "tensorflow": ["python", "machine learning", "keras"],
  "pytorch": ["python", "machine learning", "deep learning"],
  "data science": ["python", "r", "pandas", "numpy", "machine learning"],
};

// ─── Role Relevance Keywords ─────────────────────────────────────────────────

const ROLE_CLUSTERS: Record<string, string[]> = {
  "fullstack": ["full stack", "full-stack", "fullstack", "software engineer", "web developer", "application developer"],
  "frontend": ["frontend", "front-end", "ui developer", "react developer", "web developer", "ui engineer"],
  "backend": ["backend", "back-end", "server-side", "api developer", "software engineer"],
  "mobile": ["mobile developer", "ios developer", "android developer", "flutter developer", "react native"],
  "data": ["data engineer", "data scientist", "data analyst", "machine learning engineer", "ml engineer"],
  "devops": ["devops", "sre", "site reliability", "platform engineer", "infrastructure"],
  "design": ["ui designer", "ux designer", "product designer", "graphic designer"],
  "management": ["engineering manager", "tech lead", "engineering director", "cto", "vp engineering"],
  "qa": ["qa engineer", "test engineer", "sDET", "quality assurance", "automation engineer"],
};

// ─── Build User Profile ──────────────────────────────────────────────────────

export function buildUserProfile(profileData: {
  skills?: Array<{ name: string; level?: number }> | string[];
  experience?: string;
  projects?: Array<{ name: string; tech?: string[]; description?: string }>;
  experiences?: Array<{ role?: string; description?: string; skills?: string[] }>;
  suggestedRoles?: string[];
  resumeCategory?: string;
  resumeSummary?: string;
}): UserProfile {
  // Extract and normalize skills
  const rawSkills: string[] = [];
  if (Array.isArray(profileData.skills)) {
    for (const s of profileData.skills) {
      if (typeof s === "string") rawSkills.push(s);
      else if (s && typeof s === "object" && "name" in s) rawSkills.push(s.name);
    }
  }
  const skills = normalizeSkillsList(rawSkills);

  // Extract experience years from string like "2 years" or "0-1 years"
  let experienceYears = 0;
  if (profileData.experience) {
    const match = profileData.experience.match(/(\d+)/);
    if (match) experienceYears = parseInt(match[1], 10);
  }

  // If no explicit experience, try to infer from work experiences
  if (experienceYears === 0 && profileData.experiences?.length) {
    // Count unique work experiences as a proxy
    experienceYears = Math.min(profileData.experiences.length * 2, 10);
  }

  // Determine career stage
  let careerStage = "Unknown";
  if (experienceYears === 0) careerStage = "Fresher";
  else if (experienceYears <= 2) careerStage = "Early Career";
  else if (experienceYears <= 5) careerStage = "Mid Level";
  else if (experienceYears <= 8) careerStage = "Senior";
  else careerStage = "Leadership";

  // Extract project technologies
  const projects = (profileData.projects || []).map(p => ({
    name: p.name,
    tech: normalizeSkillsList(p.tech || []),
  }));

  return {
    skills,
    experienceYears,
    careerStage,
    projects,
    suggestedRoles: profileData.suggestedRoles || [],
    resumeCategory: profileData.resumeCategory || "",
    resumeSummary: profileData.resumeSummary || "",
  };
}

// ─── Skill Categorization ────────────────────────────────────────────────────

/**
 * Categorizes a job skill relative to user skills.
 * Returns the best match type found, or "unrelated".
 */
function categorizeSkill(
  jobSkill: string,
  userSkillsNormalized: Set<string>,
  userSkillOriginals: string[],
): { type: SkillMatchType; matchedUserSkill: string; confidence: number } {
  const normalized = jobSkill.toLowerCase().trim();
  const jobCanonical = normalizeSkillName(jobSkill).toLowerCase();

  // 1. Exact match (raw)
  if (userSkillsNormalized.has(normalized)) {
    return { type: "exact", matchedUserSkill: normalized, confidence: 1.0 };
  }

  // 2. Canonical match — both normalize to the same name (e.g. ReactJS → React, react → React)
  if (jobCanonical && userSkillsNormalized.has(jobCanonical)) {
    return { type: "equivalent", matchedUserSkill: jobCanonical, confidence: 0.95 };
  }
  for (const uSkill of userSkillsNormalized) {
    const uCanonical = normalizeSkillName(uSkill).toLowerCase();
    if (uCanonical && uCanonical === jobCanonical) {
      return { type: "equivalent", matchedUserSkill: uSkill, confidence: 0.95 };
    }
  }

  // 3. Related match (semantic relationship: React → Next.js, Node.js → Express.js)
  const relatedForJob = RELATED_SKILLS_MAP[normalized] || [];
  for (const related of relatedForJob) {
    const relNorm = related.toLowerCase().trim();
    const relCanonical = normalizeSkillName(related).toLowerCase();
    if (userSkillsNormalized.has(relNorm) || userSkillsNormalized.has(relCanonical)) {
      return { type: "related", matchedUserSkill: relNorm, confidence: 0.6 };
    }
  }

  // Also check reverse: user skill → related to job skill
  for (const userSkill of userSkillsNormalized) {
    const relatedForUser = RELATED_SKILLS_MAP[userSkill] || [];
    if (relatedForUser.some(r => r.toLowerCase().trim() === normalized || normalizeSkillName(r).toLowerCase() === jobCanonical)) {
      return { type: "related", matchedUserSkill: userSkill, confidence: 0.55 };
    }
  }

  return { type: "unrelated", matchedUserSkill: "", confidence: 0 };
}

// ─── Role Relevance Score ────────────────────────────────────────────────────

function calculateRoleRelevance(
  jobTitle: string,
  userProfile: UserProfile,
  jobDescription: string,
): number {
  const titleLower = (jobTitle || "").toLowerCase();
  const descLower = (jobDescription || "").toLowerCase();
  const fullText = `${titleLower} ${descLower}`;

  // Check user's suggested roles
  const userRoles = userProfile.suggestedRoles.map(r => r.toLowerCase());
  const resumeCategory = (userProfile.resumeCategory || "").toLowerCase();

  let score = 0;

  // Determine which cluster the user belongs to based on skills
  const userClusterScores: Record<string, number> = {};
  for (const [cluster, keywords] of Object.entries(ROLE_CLUSTERS)) {
    let count = 0;
    for (const skill of userProfile.skills) {
      const skillLower = skill.toLowerCase();
      // Check if skill is commonly associated with this cluster
      const clusterSkillMap: Record<string, string[]> = {
        frontend: ["react", "vue.js", "angular", "html", "css", "javascript", "typescript", "tailwind css", "sass"],
        backend: ["node.js", "express.js", "django", "flask", "fastapi", "java", "spring boot", "go", "ruby on rails", "php", "laravel"],
        fullstack: ["react", "node.js", "next.js", "vue.js", "mongodb", "postgresql", "express.js"],
        mobile: ["flutter", "swift", "kotlin", "react native", "dart"],
        data: ["python", "tensorflow", "pytorch", "machine learning", "sql", "pandas", "numpy", "r"],
        devops: ["docker", "kubernetes", "aws", "terraform", "ci/cd", "jenkins"],
        design: ["figma", "sketch", "adobe xd", "ui design", "ux design"],
        qa: ["selenium", "jest", "cypress", "testing", "automation"],
      };
      if (clusterSkillMap[cluster]?.some(cs => skillLower.includes(cs) || cs.includes(skillLower))) {
        count++;
      }
    }
    userClusterScores[cluster] = count;
  }

  // Find the user's dominant cluster
  const sortedClusters = Object.entries(userClusterScores).sort((a, b) => b[1] - a[1]);
  const primaryCluster = sortedClusters[0]?.[0] || "";
  const secondaryCluster = sortedClusters[1]?.[1] > 0 ? sortedClusters[1]?.[0] : "";

  // Score based on job title matching user's cluster
  for (const [cluster, keywords] of Object.entries(ROLE_CLUSTERS)) {
    if (cluster === primaryCluster && keywords.some(kw => fullText.includes(kw))) {
      score += 40;
    } else if (cluster === secondaryCluster && keywords.some(kw => fullText.includes(kw))) {
      score += 25;
    } else if (keywords.some(kw => fullText.includes(kw))) {
      score += 10;
    }
  }

  // Bonus for user-suggested roles matching job title
  for (const role of userRoles) {
    if (titleLower.includes(role) || role.includes(titleLower.split(" ")[0] || "")) {
      score += 20;
    }
  }

  // Bonus for resume category relevance
  if (resumeCategory) {
    const catLower = resumeCategory.toLowerCase();
    if (fullText.includes(catLower)) {
      score += 15;
    }
  }

  // Title keyword relevance from user skills
  const titleWords = titleLower.split(/\s+/);
  for (const skill of userProfile.skills) {
    const sLower = skill.toLowerCase();
    if (titleWords.some(w => w.includes(sLower) || sLower.includes(w))) {
      score += 15;
    }
  }

  return Math.min(100, score);
}

// ─── Experience Compatibility Score ───────────────────────────────────────────

function calculateExperienceCompatibility(
  jobTitle: string,
  jobDescription: string,
  jobRequirements: string[],
  userProfile: UserProfile,
): number {
  const expReq = extractExperienceRequirements(
    jobTitle,
    jobDescription,
    jobRequirements,
  );

  const careerStage = classifyCareerStage(jobTitle, expReq, jobDescription);
  const candidateExp = userProfile.experienceYears;

  // Entry-level / fresher jobs get a boost for candidates with projects
  const hasProjects = userProfile.projects.length > 0;
  const projectBoost = hasProjects ? 10 : 0;

  if (expReq.confidence === "none") {
    // No explicit experience requirement — baseline score
    return 60 + projectBoost;
  }

  const min = expReq.minYears ?? 0;
  const max = expReq.maxYears;

  if (candidateExp === 0) {
    // Fresher candidate
    if (min === 0) return 90 + projectBoost;
    if (min <= 1 && hasProjects) return 70 + projectBoost;
    if (min <= 2) return 50 + projectBoost;
    return Math.max(15, 60 - min * 15);
  }

  // Has experience
  if (candidateExp >= min) {
    if (max !== undefined && candidateExp <= max) return 95; // Perfect range
    if (max !== undefined && candidateExp > max) {
      const overExp = candidateExp - max;
      return Math.max(50, 90 - overExp * 10); // Over-qualified penalty (mild)
    }
    return 85; // Meets minimum but no upper bound
  }

  // Under-experienced
  const deficit = min - candidateExp;
  if (deficit <= 1 && hasProjects) return 65 + projectBoost;
  if (deficit <= 2) return Math.max(30, 70 - deficit * 15);
  return Math.max(10, 60 - deficit * 12);
}

// ─── Main Matching Function ──────────────────────────────────────────────────

export interface MatchingInput {
  jobId: string;
  title: string;
  company?: string;
  skills: string[];
  description?: string;
  requirements?: string[];
  experience?: string;
  category?: string;
}

/**
 * Calculate a comprehensive match score between a user profile and a job.
 * Returns a detailed JobMatchResult with individual scores and explanations.
 */
export function calculateJobMatch(
  job: MatchingInput,
  userProfile: UserProfile,
): JobMatchResult {
  const jobId = job.jobId;
  const jobSkills = (job.skills || []).map(s => s.toLowerCase().trim()).filter(Boolean);
  const userSkills = userProfile.skills.map(s => s.toLowerCase().trim());
  const userSkillsNormalized = new Set(userSkills);
  const jobRequirements = job.requirements || [];
  const description = job.description || "";

  // Categorize each job skill
  const matchedSkills: MatchedSkill[] = [];
  const relatedSkills: Array<{ userSkill: string; jobSkill: string; relationship: string }> = [];
  const missingRequiredSkills: string[] = [];
  const missingPreferredSkills: string[] = [];

  // Determine which skills are required vs preferred by analyzing text position
  const reqTextLower = jobRequirements.map(r => r.toLowerCase()).join(" ");
  const descLower = description.toLowerCase();

  let exactCount = 0;
  let equivalentCount = 0;
  let relatedCount = 0;
  let totalWeightedScore = 0;

  for (const js of jobSkills) {
    const result = categorizeSkill(js, userSkillsNormalized, userSkills);

    if (result.type === "exact" || result.type === "equivalent") {
      matchedSkills.push({ jobSkill: js, userSkill: result.matchedUserSkill, type: result.type });
      if (result.type === "exact") {
        exactCount++;
        totalWeightedScore += 1.0;
      } else {
        equivalentCount++;
        totalWeightedScore += 0.9;
      }
    } else if (result.type === "related") {
      relatedSkills.push({ userSkill: result.matchedUserSkill, jobSkill: js, relationship: "strong" });
      relatedCount++;
      totalWeightedScore += 0.5;
    } else {
      // Unrelated — check if it's mentioned as required in the job
      const isRequired = reqTextLower.includes(js) || descLower.includes(`required: ${js}`) || descLower.includes(`must have: ${js}`);
      if (isRequired) {
        missingRequiredSkills.push(js);
      } else {
        missingPreferredSkills.push(js);
      }
    }
  }

  // ─── Skill Score (40%) ────────────────────────────────────────────────────
  // Measures how many of the job's skills the user has (exact + equivalent)
  const totalJobSkills = jobSkills.length || 1;
  const exactAndEquivalent = exactCount + equivalentCount;
  const skillCoverage = exactAndEquivalent / totalJobSkills;
  // Apply diminishing returns to avoid fake high scores
  const skillScore = Math.min(95, Math.round(skillCoverage * 100 * (exactAndEquivalent >= 3 ? 1.0 : 0.85)));

  // ─── Semantic Score (25%) ─────────────────────────────────────────────────
  // Broader semantic understanding including related skills
  const semanticRaw = totalWeightedScore / totalJobSkills;
  const semanticScore = Math.min(95, Math.round(semanticRaw * 100 * 1.2));

  // ─── Role Score (15%) ─────────────────────────────────────────────────────
  const roleScore = calculateRoleRelevance(job.title, userProfile, description);

  // ─── Experience Score (10%) ────────────────────────────────────────────────
  const experienceScore = calculateExperienceCompatibility(
    job.title, description, jobRequirements, userProfile,
  );

  // ─── Preferred Skills Score (10%) ─────────────────────────────────────────
  // Bonus for having preferred/nice-to-have skills
  const preferredCount = relatedCount;
  const preferredScore = Math.min(100, Math.round((preferredCount / Math.max(totalJobSkills * 0.3, 1)) * 100));

  // ─── Weighted Overall Score ───────────────────────────────────────────────
  const overallRaw =
    skillScore * 0.40 +
    semanticScore * 0.25 +
    roleScore * 0.15 +
    experienceScore * 0.10 +
    preferredScore * 0.10;

  // Anti-inflation: cap overall score lower if the user has very few matching skills
  let overallScore = Math.round(overallRaw);
  if (exactAndEquivalent === 0 && relatedCount === 0) {
    overallScore = Math.min(overallScore, 15);
  } else if (exactAndEquivalent <= 1 && relatedCount <= 1) {
    overallScore = Math.min(overallScore, 45);
  } else if (exactAndEquivalent === 0) {
    overallScore = Math.min(overallScore, 35);
  }

  overallScore = Math.max(0, Math.min(100, overallScore));

  // ─── Reason String ────────────────────────────────────────────────────────
  let reason = "";
  if (overallScore >= 85) {
    reason = "Excellent match — your skills align closely with this role.";
  } else if (overallScore >= 70) {
    reason = "Strong match — you cover most of the key requirements.";
  } else if (overallScore >= 55) {
    reason = "Good match — you have several relevant skills for this role.";
  } else if (overallScore >= 40) {
    reason = "Moderate match — some skills overlap, but key gaps exist.";
  } else if (overallScore >= 20) {
    reason = "Weak match — limited skill overlap with this role.";
  } else {
    reason = "Poor match — this role requires different expertise.";
  }

  return {
    jobId,
    overallScore,
    skillScore,
    semanticScore,
    roleScore,
    experienceScore,
    preferredScore,
    matchedSkills,
    relatedSkills,
    missingRequiredSkills,
    missingPreferredSkills,
    totalJobSkills,
    matchedCount: exactAndEquivalent,
    reason,
  };
}

// ─── Batch Matching ──────────────────────────────────────────────────────────

/**
 * Score and rank all jobs against the user profile.
 * Returns results sorted by overallScore descending.
 */
export function matchAllJobs(
  jobs: MatchingInput[],
  userProfile: UserProfile,
  options?: { minScore?: number },
): JobMatchResult[] {
  const minScore = options?.minScore ?? 0;

  // Phase 1: Fast pre-filter using normalized skill names to reduce the
  // candidate set before running the expensive calculateJobMatch on each.
  const userSkillsNorm = new Set(
    userProfile.skills.map(s => normalizeSkillName(s).toLowerCase())
  );

  const candidates = jobs.filter(job => {
    // Always include jobs whose title/role matches user's suggested roles
    if (userProfile.suggestedRoles?.length) {
      const titleLower = job.title.toLowerCase();
      const companyLower = (job.company || '').toLowerCase();
      for (const role of userProfile.suggestedRoles) {
        if (titleLower.includes(role.toLowerCase())) return true;
      }
    }
    // Check skills overlap
    const jobSkills = (job.skills || []).map(s => normalizeSkillName(s).toLowerCase());
    if (jobSkills.some(s => userSkillsNorm.has(s))) return true;
    // Check text fields for skill mentions
    const text = `${job.title} ${job.description || ''} ${(job.requirements || []).join(' ')}`.toLowerCase();
    for (const skill of userSkillsNorm) {
      // Check both the normalized form and the original short form
      if (text.includes(skill) || text.includes(skill.replace(/\./g, ''))) return true;
    }
    return false;
  });

  // Phase 2: Run full scoring only on candidates
  const results = candidates
    .map(job => calculateJobMatch(job, userProfile))
    .filter(r => r.overallScore > minScore);

  results.sort((a, b) => b.overallScore - a.overallScore);
  return results;
}

// ─── In-Memory Match Cache ───────────────────────────────────────────────────
// Key: userId + content hash of skills array → cached match scores per job

const matchCache = new Map<string, { data: Map<string, JobMatchResult>; time: number }>();
const MATCH_CACHE_TTL = 10 * 60 * 1000; // 10 minutes

function getProfileHash(skills: string[]): string {
  return skills.map(s => s.toLowerCase().trim()).sort().join("|");
}

export function getCachedMatchResult(
  userId: string,
  skills: string[],
  jobId: string,
): JobMatchResult | null {
  const key = `${userId}:${getProfileHash(skills)}`;
  const cached = matchCache.get(key);
  if (!cached || Date.now() - cached.time > MATCH_CACHE_TTL) {
    matchCache.delete(key);
    return null;
  }
  return cached.data.get(jobId) || null;
}

export function cacheMatchResult(
  userId: string,
  skills: string[],
  result: JobMatchResult,
): void {
  const key = `${userId}:${getProfileHash(skills)}`;
  let cached = matchCache.get(key);
  if (!cached || Date.now() - cached.time > MATCH_CACHE_TTL) {
    cached = { data: new Map(), time: Date.now() };
    matchCache.set(key, cached);
  }
  cached.data.set(result.jobId, result);
}

export function clearMatchCache(userId?: string): void {
  if (userId) {
    for (const key of matchCache.keys()) {
      if (key.startsWith(`${userId}:`)) {
        matchCache.delete(key);
      }
    }
  } else {
    matchCache.clear();
  }
}
