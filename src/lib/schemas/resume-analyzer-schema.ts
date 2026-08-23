import { z } from "zod";

// Clamp helper for numbers
const clampScore = (val: number) => Math.max(0, Math.min(100, Math.round(val)));

export const PrioritySchema = z.enum(["high", "medium", "low"]).catch("medium");

export const ScoreDetailSchema = z.object({
  score: z.number().transform(clampScore).catch(60),
  maxScore: z.number().transform(clampScore).catch(100),
  reason: z.string().catch("Section evaluated."),
  positives: z.array(z.string()).catch([]),
  problems: z.array(z.string()).catch([]),
  recruiterPerspective: z.string().catch("Evaluated from recruiter perspective."),
  atsPerspective: z.string().catch("Evaluated from ATS perspective."),
  improvements: z.array(z.string()).catch([]),
  expectedScoreAfterFix: z.number().transform(clampScore).catch(80),
  priority: PrioritySchema,
  missingSkills: z.array(z.string()).optional().catch([]),
  evidence: z.array(z.string()).optional().catch([]),
});

export const CandidateCategorySchema = z.enum([
  "Student",
  "Fresher",
  "Intern",
  "Junior Engineer",
  "Mid-Level Engineer",
  "Senior Engineer"
]).catch("Mid-Level Engineer");

export const ROIImprovementSchema = z.object({
  title: z.string().catch("Optimize Experience Bullets"),
  action: z.string().catch("Add metrics and action verbs."),
  category: z.string().catch("General"),
  currentScore: z.number().transform(clampScore).catch(65),
  expectedScore: z.number().transform(clampScore).catch(72),
  scoreGain: z.number().catch(7),
  shortlistGain: z.string().catch("+10%"),
  priority: PrioritySchema,
  rationale: z.string().catch("Improves recruiter shortlist rating."),
});

export const RecruiterVerdictSchema = z.object({
  verdict: z.string().catch("Evaluated candidate profile against software engineering standards."),
  wouldShortlist: z.enum(["YES", "MAYBE", "NO"]).catch("MAYBE"),
  shortlistingProbability: z.string().catch("75% Moderate"),
  atsPassProbability: z.string().catch("80% High"),
  marketCompetitiveness: z.string().catch("Top 25% in Candidate Pool"),
  resumeTier: z.string().catch("Tier 2 - Competitive Candidate"),
  careerCategory: CandidateCategorySchema,
  peerBenchmarkComparison: z.string().catch("Compared against peers in candidate category pool."),
  topStrengths: z.array(z.string()).catch(["Clear section structure."]),
  biggestWeakness: z.string().catch("Experience lines require quantified metric outputs."),
  highestROIImprovement: ROIImprovementSchema.optional(),
  roiImprovements: z.array(ROIImprovementSchema).catch([]),
  recommendedRoles: z.array(z.string()).catch(["Software Engineer"]),
});

export const DetailedKeywordSchema = z.object({
  term: z.string().catch("Keyword"),
  status: z.enum(["matched", "missing", "weak"]).catch("missing"),
  category: z.enum(["technical", "industry", "soft-skill"]).catch("technical"),
  location: z.string().catch("Not found"),
  importance: PrioritySchema,
  estimatedAtsImpact: z.number().transform(clampScore).catch(5),
  recruiterReason: z.string().catch("Keyword increases ATS profile relevance."),
});

export const KeywordAnalysisSchema = z.object({
  matched: z.array(z.string()).catch([]),
  missing: z.array(z.string()).catch([]),
  weak: z.array(z.string()).catch([]),
  technical: z.array(z.string()).catch([]),
  industry: z.array(z.string()).catch([]),
  trending: z.array(z.string()).catch([]),
  density: z.number().catch(0.05),
  detailedList: z.array(DetailedKeywordSchema).catch([]),
});

export const SkillsBreakdownSchema = z.object({
  programmingLanguages: z.array(z.string()).catch([]),
  frameworks: z.array(z.string()).catch([]),
  databases: z.array(z.string()).catch([]),
  cloud: z.array(z.string()).catch([]),
  devops: z.array(z.string()).catch([]),
  aiMl: z.array(z.string()).catch([]),
  tools: z.array(z.string()).catch([]),
  softSkills: z.array(z.string()).catch([]),
  missing: z.array(z.string()).catch([]),
  recommended: z.array(z.string()).catch([]),
  trendingSkills: z.array(z.string()).catch([]),
  nextToLearn: z.array(z.string()).catch([]),
});

export const SeniorityAnalysisSchema = z.object({
  level: z.enum(["Junior", "Mid-Level", "Senior", "Lead", "Executive"]).catch("Mid-Level"),
  title: z.string().catch("Professional Candidate"),
  reasoning: z.string().catch("Benchmark based on layout and experience."),
  readinessScore: z.number().transform(clampScore).catch(70),
  marketSalaryEstimate: z.string().catch("Estimated market rate"),
  growthPath: z.array(z.string()).catch([]),
});

export const SuggestionItemSchema = z.object({
  original: z.string().catch(""),
  improved: z.string().catch(""),
  rationale: z.string().catch(""),
});

export const ProjectAuditSchema = z.object({
  projectName: z.string().catch("Project Audit"),
  currentDescription: z.string().catch(""),
  score: z.number().transform(clampScore).optional().catch(70),
  complexity: z.enum(["High", "Medium", "Low"]).optional().catch("Medium"),
  strengths: z.array(z.string()).catch([]),
  weaknesses: z.array(z.string()).catch([]),
  missingBusinessImpact: z.string().catch("Add business context/impact metrics."),
  missingMetrics: z.array(z.string()).catch([]),
  missingActionVerbs: z.array(z.string()).catch([]),
  recruiterImpression: z.string().catch("Manager looking for clear STAR alignment."),
  suggestedRewrite: z.string().catch(""),
  expectedImprovement: z.string().catch(""),
  suggestions: z.array(SuggestionItemSchema).catch([]),
});

export const BulletSuggestionSchema = z.object({
  original: z.string().catch(""),
  improved: z.string().catch(""),
  rationale: z.string().catch(""),
});

export const ExperienceEvaluationsSchema = z.object({
  impact: z.string().catch("Review impact statements."),
  leadership: z.string().catch("Highlight ownership elements."),
  ownership: z.string().catch("Refine responsibility lines."),
  achievements: z.string().catch("Quantify achievements."),
  businessValue: z.string().catch("Link role output to company metrics."),
});

export const ExperienceAuditSchema = z.object({
  company: z.string().catch("Company Name"),
  role: z.string().catch("Professional Role"),
  period: z.string().catch(""),
  evaluations: ExperienceEvaluationsSchema.catch({
    impact: "Review impact statements.",
    leadership: "Highlight ownership elements.",
    ownership: "Refine responsibility lines.",
    achievements: "Quantify achievements.",
    businessValue: "Link role output to company metrics.",
  }),
  recruiterImpression: z.string().catch("Recruiter checks for consistency and tenure."),
  atsCompatibility: z.string().catch("Standard parser keyword index verified."),
  bulletSuggestions: z.array(BulletSuggestionSchema).catch([]),
});

export const GrammarAnalysisSchema = z.object({
  passiveVoiceLines: z.array(z.string()).catch([]),
  weakWordings: z.array(z.string()).catch([]),
  repetitivePhrases: z.array(z.string()).catch([]),
  grammarMistakes: z.array(z.string()).catch([]),
  sentenceImprovements: z.array(SuggestionItemSchema).catch([]),
});

export const SummaryReviewSchema = z.object({
  score: z.number().transform(clampScore).catch(70),
  professionalism: z.string().catch("Professional summary layout audit complete."),
  confidence: z.string().catch("Medium"),
  technicalDepth: z.string().catch("Standard depth."),
  readability: z.string().catch("Readable formatting."),
  recruiterAppeal: z.string().catch("Average recruiter appeal."),
  suggestedRewrite: z.string().catch("Include high impact achievements."),
});

export const CoachRecommendationsSchema = z.object({
  learning: z.array(z.string()).catch([]),
  portfolio: z.array(z.string()).catch([]),
  github: z.array(z.string()).catch([]),
  linkedin: z.array(z.string()).catch([]),
});

export const CoachInsightsSchema = z.object({
  recruiterImpression: z.string().catch("Resume shows structured path with areas for optimization."),
  interviewReadiness: z.string().catch("Medium (60%)"),
  strengths: z.array(z.string()).catch(["Resume contains clear format headers."]),
  weaknesses: z.array(z.string()).catch([]),
  growthSuggestions: z.array(z.string()).catch([]),
  recommendations: CoachRecommendationsSchema.catch({
    learning: [],
    portfolio: [],
    github: [],
    linkedin: [],
  }),
  mostSuitableRoles: z.array(z.string()).catch(["Professional Practitioner"]),
  rolesToAvoid: z.array(z.string()).catch([]),
  expectedSalaryRange: z.string().catch("Standard market rate"),
  maturityLevel: z.string().catch("Professional Practitioner"),
});

export const RoadmapStepSchema = z.object({
  priority: PrioritySchema,
  title: z.string().catch("Improvement Step"),
  reason: z.string().catch(""),
});

export const RawAIScoresSchema = z.object({
  overall: ScoreDetailSchema.optional(),
  skills: ScoreDetailSchema.optional(),
  ats: ScoreDetailSchema.optional(),
  formatting: ScoreDetailSchema.optional(),
  experience: ScoreDetailSchema.optional(),
  projects: ScoreDetailSchema.optional(),
  education: ScoreDetailSchema.optional(),
  achievements: ScoreDetailSchema.optional(),
  grammar: ScoreDetailSchema.optional(),
}).catch({});

export const RawAIAnalysisSchema = z.object({
  verdict: RecruiterVerdictSchema.optional(),
  scores: RawAIScoresSchema.optional(),
  projectAnalysis: z.array(ProjectAuditSchema).catch([]),
  experienceAnalysis: z.array(ExperienceAuditSchema).catch([]),
  keywords: KeywordAnalysisSchema.optional(),
  skills: SkillsBreakdownSchema.optional(),
  grammar: GrammarAnalysisSchema.optional(),
  summaryReview: SummaryReviewSchema.optional(),
  coach: CoachInsightsSchema.optional(),
  seniority: SeniorityAnalysisSchema.optional(),
  roadmap: z.array(RoadmapStepSchema).catch([]),
  resumeCategory: z.string().catch("General Professional"),
});

export type RawAIAnalysisValidated = z.infer<typeof RawAIAnalysisSchema>;
