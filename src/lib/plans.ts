// ============================================================
// lib/plans.ts — Single Source of Truth for All Pricing Plans
// ============================================================
// Every pricing component reads from this config.
// When Dodo Payments is integrated, populate dodoMonthlyProductId
// and dodoYearlyProductId with the actual product IDs.

import type { PricingPlan } from '@/types/subscription';

// Re-export so components can import PricingPlan directly from lib/plans
export type { PricingPlan };

export const FREE_PLAN_FEATURES = [
  '50 job openings accessed per day',
  '2 job searches per day',
  '2 Match My Skills per day',
  '2 resume uploads per day',
  '20 saved jobs',
  'Resume Analysis — Pro',
  'ATS Score — Pro',
];

// Pro Monthly features — authoritative numbers (match backend PLAN_LIMITS).
export const PRO_MONTHLY_FEATURES = [
  '200 job openings accessed per day',
  'Unlimited job searches',
  'Unlimited Match My Skills',
  '5 resume uploads per day',
  '3 Resume Analyses per week',
  '3 ATS Scores per week',
  'No restrictive saved-job limit',
];

// Legacy alias used by several components (UpgradeModal, dashboard etc.)
export const PRO_PLAN_FEATURES = PRO_MONTHLY_FEATURES;

export const PRO_YEARLY_FEATURES = [
  '250 job openings accessed per day',
  'Unlimited job searches',
  'Unlimited Match My Skills',
  '7 resume uploads per day',
  '5 Resume Analyses per week',
  '5 ATS Scores per week',
  'No restrictive saved-job limit',
  'Best value — save 16% vs monthly',
];

// Alias used by the pricing page cards.
export const PRO_YEARLY_PLAN_FEATURES = PRO_YEARLY_FEATURES;

export const RECRUITER_PLAN_FEATURES = [
  'Everything in Pro',
  'Dedicated Account Manager',
  'Custom AI Model Fine-tuning',
  'Bulk Resume Processing',
  'API Access',
  'Custom Integrations',
  'Advanced Analytics Dashboard',
  'SLA-backed Uptime',
];

export const PLANS: PricingPlan[] = [
  {
    id: 'free',
    name: 'Free',
    description: 'Essential tools and access to help you find your next opportunity.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    buttonText: 'Get Started Free',
    buttonVariant: 'outline',
    features: FREE_PLAN_FEATURES,
    dodoMonthlyProductId: '',
    dodoYearlyProductId: '',
  },
  {
    id: 'pro_monthly',
    name: 'Pro Monthly',
    description: 'Unlimited tools and access to accelerate your job search.',
    monthlyPrice: 117,
    yearlyPrice: null,
    buttonText: 'Upgrade Monthly',
    buttonVariant: 'outline',
    features: PRO_MONTHLY_FEATURES,
    dodoMonthlyProductId: '',
    dodoYearlyProductId: '',
  },
  {
    id: 'pro_yearly',
    name: 'Pro Yearly',
    description: 'Maximum value and access for long-term career growth.',
    monthlyPrice: null,
    yearlyPrice: 1179,
    badge: 'Most Popular',
    recommended: true,
    buttonText: 'Upgrade Yearly',
    buttonVariant: 'default',
    features: PRO_YEARLY_FEATURES,
    dodoMonthlyProductId: '',
    dodoYearlyProductId: '',
  },
];

/**
 * Feature comparison matrix for the /pricing comparison table.
 * Each entry maps a feature label to whether each plan includes it.
 */
export interface ComparisonRow {
  feature: string;
  category: string;
  free: boolean | string;   // true, false, or a string like "5/month"
  pro: boolean | string;
  recruiter: boolean | string;
}

export const COMPARISON_ROWS: ComparisonRow[] = [
  // Core
  { feature: 'Job openings accessed per day', category: 'Core', free: '50', pro: '200 (yearly: 250)', recruiter: 'Unlimited' },
  { feature: 'Job searches per day', category: 'Core', free: '2', pro: 'Unlimited', recruiter: 'Unlimited' },
  { feature: 'Match My Skills per day', category: 'Core', free: '2', pro: 'Unlimited', recruiter: 'Unlimited' },
  { feature: 'Resume uploads per day', category: 'Core', free: '2', pro: '5 (yearly: 7)', recruiter: 'Unlimited' },
  { feature: 'Saved Jobs', category: 'Core', free: '20 max', pro: 'No restrictive limit', recruiter: 'No restrictive limit' },
  // AI Features
  { feature: 'Resume Analysis per week', category: 'AI', free: false, pro: '3 (yearly: 5)', recruiter: 'Unlimited' },
  { feature: 'ATS Score per week', category: 'AI', free: false, pro: '3 (yearly: 5)', recruiter: 'Unlimited' },
  // Enterprise
  { feature: 'Email Support', category: 'Support', free: false, pro: true, recruiter: true },
  { feature: 'Priority Support', category: 'Support', free: false, pro: false, recruiter: true },
  { feature: 'Dedicated Account Manager', category: 'Support', free: false, pro: false, recruiter: true },
  { feature: 'API Access', category: 'Enterprise', free: false, pro: false, recruiter: true },
  { feature: 'Custom Integrations', category: 'Enterprise', free: false, pro: false, recruiter: true },
  { feature: 'SLA-backed Uptime', category: 'Enterprise', free: false, pro: false, recruiter: true },
];

export const FAQ_ITEMS = [
  {
    question: 'Is Gohyred really free?',
    answer:
      'Yes! We offer a generous free tier that gives you access to basic job matching, resume uploads, jobs saves upto 20. You only pay when you want to unlock advanced features like unlimited matches, Job visits: 200–250, Resume uploads: 5–7 per week, Resume analysis: 3–5 per week',
  },
  {
    question: 'What is the difference between monthly and yearly billing?',
    answer:
      'Yearly billing saves you 16% compared to monthly billing (₹1,179/year vs ₹117/month × 12 = ₹1,404). You are billed once a year and get all Pro features for the entire year.',
  },
  {
    question: 'What payment methods are accepted?',
    answer:
      'We accept all major credit cards, debit cards, UPI, and net banking through our payment partner Dodo Payments. EMI options may be available for eligible cards.',
  },
  {
    question: 'Do you offer a free trial for Pro?',
    answer:
      'We are working on introducing a free trial for the Pro plan. For now, the Free plan gives you a generous set of features to evaluate whether Pro is right for you.',
  },
  {
    question: 'Is my payment information secure?',
    answer:
      'Absolutely. Payments are processed by Dodo Payments, a PCI-DSS compliant payment processor. Gohyred never stores your card details.',
  },
];

export const TRUST_BADGES = [
  { iconName: 'Shield' as const, label: 'Secure Payments', sub: 'Safe & protected transactions' },
  { iconName: 'Zap' as const,    label: 'Instant Access',  sub: 'Pro access activated instantly' },
];

export const TESTIMONIALS = [
  {
    quote: "Gohyred Pro's AI resume builder helped me land 3x more interviews in just 2 weeks.",
    name: 'Priya Sharma',
    role: 'Software Engineer at Swiggy',
    avatar: 'PS',
    color: '#6366f1',
  },
  {
    quote: "The ATS optimization alone is worth every rupee. My resume pass rate went from 20% to 80%.",
    name: 'Rohan Verma',
    role: 'Product Manager at Razorpay',
    avatar: 'RV',
    color: '#10b981',
  },
  {
    quote: "Cover letter generation saves me hours. I can now apply to 10x more jobs every week.",
    name: 'Anjali Singh',
    role: 'Data Analyst at PhonePe',
    avatar: 'AS',
    color: '#f59e0b',
  },
];

export const ENTERPRISE_HIGHLIGHTS = [
  'Dedicated account manager',
  'API access & integrations',
  'Custom SLA',
];


/**
 * Get a plan by ID.
 */
export function getPlanById(id: string): PricingPlan | undefined {
  return PLANS.find((p) => p.id === id);
}

/**
 * Get the display price for a plan given the billing interval.
 * Returns null for "Contact Sales" plans.
 */
export function getPlanPrice(plan: PricingPlan, interval: 'monthly' | 'yearly'): number | null {
  return interval === 'monthly' ? plan.monthlyPrice : plan.yearlyPrice;
}

/**
 * Format a price in INR.
 */
export function formatPrice(price: number | null): string {
  if (price === null) return 'Custom';
  if (price === 0) return '₹0';
  return `₹${price.toLocaleString('en-IN')}`;
}

/**
 * Calculate savings percentage between monthly and yearly billing.
 */
export function calculateSavings(plan: PricingPlan): number | null {
  if (!plan.monthlyPrice || !plan.yearlyPrice) return null;
  const monthlyTotal = plan.monthlyPrice * 12;
  const savings = ((monthlyTotal - plan.yearlyPrice) / monthlyTotal) * 100;
  return Math.round(savings);
}
