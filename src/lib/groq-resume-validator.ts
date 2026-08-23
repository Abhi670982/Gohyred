import { z } from "zod";
import { generateAIJson } from "./ai-client";

export const GroqValidationSchema = z.object({
  careerCategory: z.object({
    status: z.enum(["agree", "disagree", "uncertain"]).catch("uncertain"),
    suggestedValue: z.string().optional(),
    reason: z.string().catch("Validated candidate category."),
  }).catch({ status: "uncertain", reason: "Category validation bypassed." }),

  verdict: z.object({
    status: z.enum(["agree", "disagree", "uncertain"]).catch("uncertain"),
    suggestedValue: z.enum(["YES", "MAYBE", "NO"]).optional(),
    reason: z.string().catch("Validated shortlist verdict."),
  }).catch({ status: "uncertain", reason: "Verdict validation bypassed." }),

  findingValidation: z.array(z.object({
    finding: z.string().catch("Finding"),
    status: z.enum(["supported", "unsupported", "insufficient_evidence"]).catch("supported"),
    reason: z.string().catch("Finding evaluated."),
  })).catch([]),

  unsupportedSkills: z.array(z.string()).catch([]),
  confidence: z.number().min(0).max(1).catch(0.8),
});

export type GroqValidationReport = z.infer<typeof GroqValidationSchema>;

export interface KeyGeminiFindings {
  careerCategory: string;
  wouldShortlist: "YES" | "MAYBE" | "NO";
  topStrengths: string[];
  biggestWeakness: string;
  recommendedRoles: string[];
  extractedSkills: string[];
  majorNegativeFindings: string[];
}

/**
 * Runs a lightweight, targeted Groq validation check to verify Gemini's key findings.
 * Does NOT re-analyze the full resume. Returns null on any failure.
 */
export async function runGroqValidation(
  resumeText: string,
  keyFindings: KeyGeminiFindings,
  jobDescription?: string
): Promise<GroqValidationReport | null> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    console.log("[Groq Validator] GROQ_API_KEY not configured. Skipping Groq validation step.");
    return null;
  }

  const truncatedText = resumeText.length > 8000 ? resumeText.slice(0, 8000) + "\n[Truncated]" : resumeText;
  let targetJDText = "";
  if (jobDescription && jobDescription.trim().length > 30) {
    targetJDText = `\nTARGET JOB DESCRIPTION:\n${jobDescription.trim().slice(0, 1500)}\n`;
  }

  const prompt = `
You are an independent Validation Layer for an automated resume evaluation pipeline.
Your ONLY task is to validate whether the primary AI's key findings are accurate and grounded in the candidate's resume text.

STRICT VALIDATION RULES:
1. You are a validation layer, NOT a resume writer or primary analyzer.
2. Validate ONLY the supplied primary findings against the resume text.
3. Do NOT invent new achievements, skills, certifications, employers, or projects.
4. Do NOT create new negative findings unless necessary to explain why a supplied claim is unsupported.
5. Treat absence of evidence as "insufficient_evidence", NOT proof that something is absent.
6. Do NOT assume a candidate knows a tool merely because their job title implies it. Explicit evidence is stronger than inference.
7. Return ONLY valid JSON matching the exact schema below.

PRIMARY FINDINGS TO VALIDATE:
- Career Category Claim: "${keyFindings.careerCategory}"
- Recruiter Shortlist Verdict Claim: "${keyFindings.wouldShortlist}"
- Top Strengths Claims: ${JSON.stringify(keyFindings.topStrengths)}
- Biggest Weakness Claim: "${keyFindings.biggestWeakness}"
- Major Negative Findings Claims: ${JSON.stringify(keyFindings.majorNegativeFindings)}
- Extracted Skills Claims: ${JSON.stringify(keyFindings.extractedSkills)}

OUTPUT JSON SCHEMA:
{
  "careerCategory": {
    "status": "agree" | "disagree" | "uncertain",
    "suggestedValue": "Student | Fresher | Intern | Junior Engineer | Mid-Level Engineer | Senior Engineer",
    "reason": "Brief explanation"
  },
  "verdict": {
    "status": "agree" | "disagree" | "uncertain",
    "suggestedValue": "YES | MAYBE | NO",
    "reason": "Brief explanation"
  },
  "findingValidation": [
    {
      "finding": "Text of negative finding or weakness",
      "status": "supported" | "unsupported" | "insufficient_evidence",
      "reason": "Why this finding is supported or unsupported by the resume text"
    }
  ],
  "unsupportedSkills": ["Skill name if hallucinated and absent from text"],
  "confidence": 0.85
}

RESUME TEXT:
---
${truncatedText}
---
${targetJDText}
`;

  try {
    console.log("[Groq Validator] Sending targeted validation request to Groq (llama-3.3-70b-versatile)...");
    
    // Set a strict 4-second timeout promise race so Groq validation never slows down response
    const groqPromise = generateAIJson<any>(prompt, {
      allowed: true,
      provider: "groq",
      key: groqKey,
    });

    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => {
        console.warn("[Groq Validator] Validation timed out after 4500ms — continuing without Groq validation.");
        resolve(null);
      }, 4500)
    );

    const rawResult = await Promise.race([groqPromise, timeoutPromise]);
    if (!rawResult) return null;

    const validated = GroqValidationSchema.safeParse(rawResult);
    if (!validated.success) {
      console.warn("[Groq Validator] Response failed Zod validation — fallback active:", validated.error.message);
      return null;
    }

    console.log("[Groq Validator] Validation succeeded. Confidence:", validated.data.confidence);
    return validated.data;
  } catch (err: any) {
    console.warn("[Groq Validator] Validation request failed (non-fatal):", err?.message || err);
    return null;
  }
}
