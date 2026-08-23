/**
 * Internal Skill Classification System
 * Categorizes skills into Explicit, Evidence-Based, and Inferred skills.
 * Ensures inferred skills do not artificially inflate score calculations.
 */

import { extractSkills } from "./skills-extractor";
import type { SkillsBreakdown } from "./resume-analyzer";

export interface ClassifiedSkill {
  name: string;
  category: "explicit" | "evidence-based" | "inferred";
  source: string;
  confidence: number;
}

export interface SkillClassificationResult {
  explicitSkills: ClassifiedSkill[];
  evidenceBasedSkills: ClassifiedSkill[];
  inferredSkills: ClassifiedSkill[];
  confirmedSkillsList: string[]; // explicit + evidence-based
  cleanedSkillsBreakdown: SkillsBreakdown;
}

/**
 * Classifies skills extracted from AI vs deterministic text extractions.
 */
export function classifySkillsInternal(
  resumeText: string,
  aiSkillsBreakdown?: SkillsBreakdown
): SkillClassificationResult {
  const normResume = resumeText.toLowerCase();

  // 1. Get explicit skills using deterministic regex extractor
  const regexExtracted = extractSkills(resumeText);
  const explicitSet = new Set<string>(regexExtracted.map((s) => s.name.toLowerCase()));

  const explicitSkills: ClassifiedSkill[] = regexExtracted.map((s) => ({
    name: s.name,
    category: "explicit",
    source: "regex-dictionary",
    confidence: 1.0,
  }));

  const evidenceBasedSkills: ClassifiedSkill[] = [];
  const inferredSkills: ClassifiedSkill[] = [];

  if (aiSkillsBreakdown) {
    const allAiSkills = [
      ...(aiSkillsBreakdown.programmingLanguages || []),
      ...(aiSkillsBreakdown.frameworks || []),
      ...(aiSkillsBreakdown.databases || []),
      ...(aiSkillsBreakdown.cloud || []),
      ...(aiSkillsBreakdown.devops || []),
      ...(aiSkillsBreakdown.aiMl || []),
      ...(aiSkillsBreakdown.tools || []),
      ...(aiSkillsBreakdown.softSkills || []),
    ];

    for (const skillName of allAiSkills) {
      if (!skillName || typeof skillName !== "string") continue;
      const lower = skillName.toLowerCase().trim();
      if (!lower) continue;

      if (explicitSet.has(lower)) {
        // Already explicit
        continue;
      }

      // Check if skill text exists anywhere in the resume text
      if (normResume.includes(lower)) {
        evidenceBasedSkills.push({
          name: skillName,
          category: "evidence-based",
          source: "resume-text-context",
          confidence: 0.85,
        });
      } else {
        inferredSkills.push({
          name: skillName,
          category: "inferred",
          source: "ai-inference",
          confidence: 0.45,
        });
      }
    }
  }

  // Confirmed skills = explicit + evidence-based (ignore inferred skills for scoring)
  const confirmedSkillsList = Array.from(
    new Set([
      ...explicitSkills.map((s) => s.name),
      ...evidenceBasedSkills.map((s) => s.name),
    ])
  );

  // Cleaned skills breakdown for frontend: remove purely inferred skills from main lists
  // so inferred skills don't leak into verified candidate skills
  const filterConfirmedOnly = (list: string[] | undefined): string[] => {
    if (!list || !Array.isArray(list)) return [];
    return list.filter((skill) => {
      const lower = skill.toLowerCase().trim();
      return normResume.includes(lower) || explicitSet.has(lower);
    });
  };

  const cleanedSkillsBreakdown: SkillsBreakdown = aiSkillsBreakdown
    ? {
        programmingLanguages: filterConfirmedOnly(aiSkillsBreakdown.programmingLanguages),
        frameworks: filterConfirmedOnly(aiSkillsBreakdown.frameworks),
        databases: filterConfirmedOnly(aiSkillsBreakdown.databases),
        cloud: filterConfirmedOnly(aiSkillsBreakdown.cloud),
        devops: filterConfirmedOnly(aiSkillsBreakdown.devops),
        aiMl: filterConfirmedOnly(aiSkillsBreakdown.aiMl),
        tools: filterConfirmedOnly(aiSkillsBreakdown.tools),
        softSkills: filterConfirmedOnly(aiSkillsBreakdown.softSkills),
        missing: aiSkillsBreakdown.missing || [],
        recommended: aiSkillsBreakdown.recommended || [],
        trendingSkills: aiSkillsBreakdown.trendingSkills || [],
        nextToLearn: aiSkillsBreakdown.nextToLearn || [],
      }
    : {
        programmingLanguages: [],
        frameworks: [],
        databases: [],
        cloud: [],
        devops: [],
        aiMl: [],
        tools: [],
        softSkills: [],
        missing: [],
        recommended: [],
        trendingSkills: [],
        nextToLearn: [],
      };

  return {
    explicitSkills,
    evidenceBasedSkills,
    inferredSkills,
    confirmedSkillsList,
    cleanedSkillsBreakdown,
  };
}
