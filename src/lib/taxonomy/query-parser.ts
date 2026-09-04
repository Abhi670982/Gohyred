import { ParsedQueryIntent, Profession, Occupation } from "./types";
import { PROFESSIONS } from "./professions";
import { OCCUPATIONS, SORTED_OCCUPATION_ALIASES } from "./occupations";
import { extractExperienceRequirements } from "@/lib/experience-extractor";
import { classifyCareerStage, CareerStage } from "@/lib/career-stage";
import { classifyEmploymentType, StandardEmploymentType } from "@/lib/utils/classifyEmploymentType";
import { extractNormalizedSkills } from "@/lib/skills-extractor";

// Ambiguous generic single tokens that must NEVER independently define an occupation
const AMBIGUOUS_STANDALONE_TOKENS = new Set([
  "engineer",
  "developer",
  "analyst",
  "manager",
  "executive",
  "associate",
  "architect",
  "consultant",
  "specialist",
  "lead",
  "head",
  "director",
  "officer",
  "assistant",
]);

// Deterministic search-intent stop-words to exclude from residual terms
export const SEARCH_INTENT_STOP_WORDS = new Set([
  "with",
  "in",
  "for",
  "of",
  "and",
  "or",
  "the",
  "a",
  "an",
  "to",
  "at",
  "by",
  "from",
  "years",
  "year",
  "yrs",
  "yr",
  "experience",
  "exp",
  "jobs",
  "job",
  "role",
  "roles",
  "opportunity",
  "opportunities",
  "opening",
  "openings",
  "looking",
  "seeking",
  "need",
  "hiring",
]);

// Common locations list for deterministic in-memory extraction
const KNOWN_LOCATIONS: Array<{ match: string; canonical: string }> = [
  { match: "bangalore", canonical: "Bengaluru, Karnataka, India" },
  { match: "bengaluru", canonical: "Bengaluru, Karnataka, India" },
  { match: "noida", canonical: "Noida, Uttar Pradesh, India" },
  { match: "delhi", canonical: "Delhi, India" },
  { match: "new delhi", canonical: "New Delhi, Delhi, India" },
  { match: "gurugram", canonical: "Gurugram, Haryana, India" },
  { match: "gurgaon", canonical: "Gurgaon, Haryana, India" },
  { match: "mumbai", canonical: "Mumbai, Maharashtra, India" },
  { match: "pune", canonical: "Pune, Maharashtra, India" },
  { match: "hyderabad", canonical: "Hyderabad, Telangana, India" },
  { match: "chennai", canonical: "Chennai, Tamil Nadu, India" },
  { match: "kolkata", canonical: "Kolkata, West Bengal, India" },
  { match: "india", canonical: "India" },
  { match: "san francisco", canonical: "San Francisco, California, United States" },
  { match: "new york", canonical: "New York, New York, United States" },
  { match: "london", canonical: "London, England, United Kingdom" },
  { match: "singapore", canonical: "Singapore" },
  { match: "toronto", canonical: "Toronto, Ontario, Canada" },
  { match: "sydney", canonical: "Sydney, New South Wales, Australia" },
  { match: "berlin", canonical: "Berlin, Germany" },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Deterministic In-Memory Query Intent Parser
 *
 * Compiles a raw user search string into structured taxonomy dimensions:
 * Seniority, Profession, Occupation, Specialization, Skills, Location, Work Mode, and Residual Terms.
 */
export function parseQueryIntent(rawQuery: string): ParsedQueryIntent {
  if (!rawQuery || typeof rawQuery !== "string") {
    return {
      rawQuery: "",
      normalizedQuery: "",
      profession: null,
      professions: [],
      occupation: null,
      occupations: [],
      specialization: null,
      skills: [],
      seniority: null,
      employmentType: null,
      location: null,
      workMode: null,
      residualTerms: [],
    };
  }

  const rawTrimmed = rawQuery.trim();
  let workingText = rawTrimmed.toLowerCase();

  // Normalize elided conjunctions (e.g. "backend or full stack engineer" -> "backend engineer or full stack engineer")
  workingText = workingText.replace(
    /\b(frontend|front-end|backend|back-end|fullstack|full stack|full-stack|mobile|qa|data|cloud|product|project)\s+(?:or|and|\/|,)\s+([a-z0-9\s\-]+?\b(engineer|developer|architect|analyst|manager|designer))\b/gi,
    (match, headRole, rest, trailingNoun) => {
      return `${headRole} ${trailingNoun} or ${rest}`;
    }
  );

  // 1. Extract Seniority (reusing experience-extractor & career-stage logic)
  const expResult = extractExperienceRequirements(rawTrimmed);
  let seniority: CareerStage | null = null;
  const stage = classifyCareerStage(rawTrimmed, expResult);
  if (stage !== "Unknown") {
    seniority = stage;
  }

  // 2. Extract Work Mode
  let workMode: "remote" | "hybrid" | "onsite" | null = null;
  if (/\b(remote|wfh|work from home|telecommute)\b/i.test(workingText)) {
    workMode = "remote";
  } else if (/\b(hybrid|flexible)\b/i.test(workingText)) {
    workMode = "hybrid";
  } else if (/\b(onsite|on-site|in-office)\b/i.test(workingText)) {
    workMode = "onsite";
  }

  // 3. Extract Employment Type (reusing classifyEmploymentType)
  let employmentType: StandardEmploymentType | null = null;
  if (/\b(full[- ]?time|fulltime)\b/i.test(workingText)) {
    employmentType = "full-time";
  } else {
    const empClassification = classifyEmploymentType({ title: rawTrimmed });
    if (empClassification.matchedBy !== "fallback_default") {
      employmentType = empClassification.standardType;
    }
  }

  // 4. Extract Location
  let location: string | null = null;
  for (const loc of KNOWN_LOCATIONS) {
    const locRegex = new RegExp(`\\b${escapeRegex(loc.match)}\\b`, "i");
    if (locRegex.test(workingText)) {
      location = loc.canonical;
      break;
    }
  }

  // 5. Extract Skills (reusing skills-extractor canonical pipeline)
  const extractedSkills = extractNormalizedSkills(rawTrimmed, "", []);
  const skillSet = new Set<string>(extractedSkills);

  // 6. Extract Occupation & Profession (Longest match first with boundary matching)
  const matchedOccupations: Occupation[] = [];
  const matchedProfessions: Profession[] = [];
  const seenOccIds = new Set<string>();
  const seenProfIds = new Set<string>();
  const matchedAliasStrs: string[] = [];
  let matchedSpecialization: string | null = null;

  // Pre-check for negative collision cases like "Executive Assistant" or "Interior Architect"
  const isExecutiveAssistant = /\bexecutive\s+assistant\b/i.test(workingText);
  const isInteriorArchitect = /\binterior\s+architect\b/i.test(workingText);

  if (!isExecutiveAssistant && !isInteriorArchitect) {
    let occScanText = workingText;
    for (const item of SORTED_OCCUPATION_ALIASES) {
      const aliasPattern = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(item.alias)}(?:$|[^a-zA-Z0-9_])`, "i");
      if (aliasPattern.test(occScanText)) {
        // Prevent bare ambiguous tokens from claiming occupation if they are standalone
        if (AMBIGUOUS_STANDALONE_TOKENS.has(item.alias.toLowerCase())) {
          continue;
        }

        const occ = OCCUPATIONS[item.occupationId];
        if (occ && !seenOccIds.has(occ.id)) {
          seenOccIds.add(occ.id);
          matchedOccupations.push(occ);
          matchedAliasStrs.push(item.alias);
          if (!matchedSpecialization && item.impliedSpecialization) {
            matchedSpecialization = item.impliedSpecialization;
          }
          if (item.impliedSkills && item.impliedSkills.length > 0) {
            for (const s of item.impliedSkills) {
              skillSet.add(s);
            }
          }
          const prof = PROFESSIONS[occ.professionId];
          if (prof && !seenProfIds.has(prof.id)) {
            seenProfIds.add(prof.id);
            matchedProfessions.push(prof);
          }
          // Mask out the matched alias in occScanText so subsequent iterations can find secondary roles
          occScanText = occScanText.replace(new RegExp(`\\b${escapeRegex(item.alias)}\\b`, "gi"), " ");
        }
      }
    }
  }

  // Resolve primary matchedOccupation and matchedProfession
  const matchedOccupation: Occupation | null = matchedOccupations[0] || null;
  let matchedProfession: Profession | null = matchedProfessions[0] || null;

  if (!matchedProfession) {
    for (const prof of Object.values(PROFESSIONS)) {
      const profPattern = new RegExp(`(?:^|[^a-zA-Z0-9_])${escapeRegex(prof.name)}(?:$|[^a-zA-Z0-9_])`, "i");
      if (profPattern.test(workingText)) {
        matchedProfession = prof;
        matchedProfessions.push(prof);
        break;
      }
    }
    if (!matchedProfession) {
      if (/\bsoftware engineering\b/i.test(workingText)) {
        matchedProfession = PROFESSIONS["software-engineering"];
        matchedProfessions.push(matchedProfession);
      } else if (/\bcybersecurity\b|\bcyber security\b/i.test(workingText)) {
        matchedProfession = PROFESSIONS["cybersecurity"];
        matchedProfessions.push(matchedProfession);
      } else if (/\bhuman resources\b/i.test(workingText)) {
        matchedProfession = PROFESSIONS["human-resources"];
        matchedProfessions.push(matchedProfession);
      }
    }
  }

  // 7. Calculate Residual Terms (Tokens not accounted for in structured intent)
  // Strip recognized tokens from working text to extract true residuals
  let residualStripped = workingText;

  for (const aliasStr of matchedAliasStrs) {
    residualStripped = residualStripped.replace(new RegExp(escapeRegex(aliasStr), "gi"), " ");
  }
  if (location) {
    for (const loc of KNOWN_LOCATIONS) {
      if (loc.canonical === location) {
        residualStripped = residualStripped.replace(new RegExp(`\\b${escapeRegex(loc.match)}\\b`, "gi"), " ");
      }
    }
  }
  if (workMode) {
    residualStripped = residualStripped.replace(/\b(remote|wfh|hybrid|onsite|on-site)\b/gi, " ");
  }
  if (employmentType) {
    residualStripped = residualStripped.replace(/\b(full-time|part-time|internship|intern|contract|freelance)\b/gi, " ");
  }

  // Strip recognized seniority words
  residualStripped = residualStripped.replace(/\b(senior|sr|junior|jr|lead|principal|staff|associate|fresher|entry-level|entry level)\b/gi, " ");

  // Strip recognized skills
  for (const s of Array.from(skillSet)) {
    residualStripped = residualStripped.replace(new RegExp(`\\b${escapeRegex(s.toLowerCase())}\\b`, "gi"), " ");
  }

  // Clean noise punctuation and strip search-intent stop-words
  const residualTerms = residualStripped
    .replace(/[|/•·–—,;:()[\]\\-]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(
      (t) =>
        t.length > 1 &&
        !AMBIGUOUS_STANDALONE_TOKENS.has(t) &&
        !SEARCH_INTENT_STOP_WORDS.has(t)
    );

  return {
    rawQuery: rawTrimmed,
    normalizedQuery: rawTrimmed.toLowerCase(),
    profession: matchedProfession,
    professions: matchedProfessions,
    occupation: matchedOccupation,
    occupations: matchedOccupations,
    specialization: matchedSpecialization,
    skills: Array.from(skillSet),
    seniority,
    employmentType,
    location,
    workMode,
    residualTerms,
  };
}
