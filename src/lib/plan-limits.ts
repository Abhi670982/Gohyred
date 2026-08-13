// ============================================================
// lib/plan-limits.ts — Single Source of Truth for Plan Limits
// ============================================================
// Every entitlement check, usage API, dashboard card and pricing
// copy reads from this config. Do NOT scatter numbers like 50/200/
// 250/2/5/7/3/20 across the codebase.

export type PlanKey = 'free' | 'pro_monthly' | 'pro_yearly';

export interface PlanLimitConfig {
  /** null = unlimited */
  jobsPerDay: number | null;
  searchesPerDay: number | null;
  matchMySkillsPerDay: number | null;
  resumeUploadsPerDay: number | null;
  resumeAnalysisPerWeek: number | null;
  atsPerWeek: number | null;
  /** null = no restrictive limit */
  savedJobs: number | null;
}

export const PLAN_LIMITS: Record<PlanKey, PlanLimitConfig> = {
  free: {
    jobsPerDay: 50,
    searchesPerDay: 2,
    matchMySkillsPerDay: 2,
    resumeUploadsPerDay: 2,
    resumeAnalysisPerWeek: 0, // not available on Free
    atsPerWeek: 0, // not available on Free
    savedJobs: 20,
  },
  pro_monthly: {
    jobsPerDay: 200,
    searchesPerDay: null,
    matchMySkillsPerDay: null,
    resumeUploadsPerDay: 5,
    resumeAnalysisPerWeek: 3,
    atsPerWeek: 3,
    savedJobs: null,
  },
  pro_yearly: {
    jobsPerDay: 250,
    searchesPerDay: null,
    matchMySkillsPerDay: null,
    resumeUploadsPerDay: 7,
    resumeAnalysisPerWeek: 5,
    atsPerWeek: 5,
    savedJobs: null,
  },
};

export const PLAN_LIMIT_KEYS: PlanKey[] = ['free', 'pro_monthly', 'pro_yearly'];

/**
 * Resolve the limit config for a plan id. Unknown/missing plans
 * fall back to the Free config so nothing ever accidentally gets
 * a higher allowance than intended.
 */
export function getPlanLimits(planId: string | null | undefined): PlanLimitConfig {
  if (planId === 'pro_monthly' || planId === 'pro_yearly') {
    return PLAN_LIMITS[planId];
  }
  return PLAN_LIMITS.free;
}

export function isProPlan(planId: string | null | undefined): boolean {
  return planId === 'pro_monthly' || planId === 'pro_yearly';
}

/**
 * Plan display labels used by dashboards / badges / usage API.
 */
export const PLAN_LABELS: Record<PlanKey, string> = {
  free: 'Free',
  pro_monthly: 'Pro (Monthly)',
  pro_yearly: 'Pro (Yearly)',
};

export function getPlanLabel(planId: string | null | undefined): string {
  if (planId === 'pro_monthly' || planId === 'pro_yearly') {
    return PLAN_LABELS[planId];
  }
  return PLAN_LABELS.free;
}
