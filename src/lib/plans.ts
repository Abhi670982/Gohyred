// ============================================================
// lib/plans.ts — Single Source of Truth for All Pricing Plans
// ============================================================
// Every pricing component reads from this config.
// When Dodo Payments is integrated, populate dodoMonthlyProductId
// and dodoYearlyProductId with the actual product IDs.

import type { PricingPlan, Currency } from '@/types/subscription';

// Re-export so components can import PricingPlan and Currency directly from lib/plans
export type { PricingPlan, Currency };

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
  '3 Resume Analysis per week',
  '3 ATS Scores per week',
  'Unlimited saved jobs',
];

// Legacy alias used by several components (UpgradeModal, dashboard etc.)
export const PRO_PLAN_FEATURES = PRO_MONTHLY_FEATURES;

export const PRO_YEARLY_FEATURES = [
  '250 job openings accessed per day',
  'Unlimited job searches',
  'Unlimited Match My Skills',
  '7 resume uploads per day',
  '5 Resume Analysis per week',
  '5 ATS Scores per week',
  'Unlimited saved jobs',
  'Best Value — Save vs Monthly',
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
    monthlyPriceUSD: 0,
    yearlyPriceUSD: 0,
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
    monthlyPrice: 99,
    yearlyPrice: null,
    monthlyPriceUSD: 2.99,
    yearlyPriceUSD: null,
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
    yearlyPrice: 999,
    monthlyPriceUSD: null,
    yearlyPriceUSD: 99.99,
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
  description?: string;
  free: boolean | string;
  pro_monthly: boolean | string;
  pro_yearly: boolean | string;
}

export const COMPARISON_ROWS: ComparisonRow[] = [
  // Job Discovery
  {
    feature: 'Job Openings Accessed',
    category: 'Job Discovery',
    description: 'Maximum daily job listings and details viewable across all aggregated portals.',
    free: '50/day',
    pro_monthly: '200/day',
    pro_yearly: '250/day',
  },
  {
    feature: 'Job Searches',
    category: 'Job Discovery',
    description: 'Number of custom job queries and keyword searches allowed per day.',
    free: '2/day',
    pro_monthly: 'Unlimited',
    pro_yearly: 'Unlimited',
  },
  {
    feature: 'Match My Skills',
    category: 'Job Discovery',
    description: 'AI-powered skill matching score between your resume profile and target job postings.',
    free: '2/day',
    pro_monthly: 'Unlimited',
    pro_yearly: 'Unlimited',
  },
  {
    feature: 'Startup Radar Access',
    category: 'Job Discovery',
    description: 'Explore high-growth tech startups on interactive regional maps, filter by funding stage and live hiring status.',
    free: 'Full Access',
    pro_monthly: 'Full Access',
    pro_yearly: 'Full Access',
  },
  // Resume & AI
  {
    feature: 'Resume Uploads',
    category: 'Resume & AI',
    description: 'Number of resume PDF/DOCX files parsed and extracted into your profile per day.',
    free: '2/day',
    pro_monthly: '5/day',
    pro_yearly: '7/day',
  },
  {
    feature: 'Resume Analysis',
    category: 'Resume & AI',
    description: 'Deep AI feedback on impact statements, key skills, and career level alignment.',
    free: false,
    pro_monthly: '3/week',
    pro_yearly: '5/week',
  },
  {
    feature: 'ATS Score',
    category: 'Resume & AI',
    description: 'Automated Applicant Tracking System compatibility check for target job descriptions.',
    free: false,
    pro_monthly: '3/week',
    pro_yearly: '5/week',
  },
  // Productivity
  {
    feature: 'Saved Jobs',
    category: 'Productivity',
    description: 'Total number of job listings you can bookmark to organize your job search workflow.',
    free: '20 total',
    pro_monthly: 'Unlimited',
    pro_yearly: 'Unlimited',
  },
];

export const FAQ_ITEMS = [
  {
    question: 'Is Gohyred really free?',
    answer:
      'Yes! We offer a generous Free plan that gives you access to basic job matching, resume uploads, and up to 20 saved jobs. You only pay when you want to unlock advanced Pro features such as unlimited job searches, higher daily job openings limits, and 5 Resume Analysis per week.',
  },
  {
    question: 'Is Startup Radar included in the Free plan?',
    answer:
      'Yes! Startup Radar is freely accessible to all users. Anyone can browse the interactive startup map, filter companies by city or funding stage, and discover active hiring signals without any restrictions.',
  },
  {
    question: 'What is the difference between monthly and yearly billing?',
    answer:
      'Yearly billing offers the best value compared to monthly billing. You are billed once per year and receive full access to all Pro features for the entire year.',
  },
  {
    question: 'What payment methods are accepted?',
    answer:
      'We accept all major credit cards, debit cards, UPI, and net banking through our secure payment partner Dodo Payments.',
  },
  {
    question: 'Do you offer a free trial for Pro?',
    answer:
      'We are working on introducing a free trial for the Pro plan. For now, the Free plan provides a comprehensive set of features to experience Gohyred before upgrading.',
  },
  {
    question: 'Is my payment information secure?',
    answer:
      'Absolutely. Payments are securely processed by Dodo Payments, a PCI-DSS compliant payment provider. Gohyred never stores your sensitive payment card details.',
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
 * Get the display price for a plan given the billing interval and currency.
 * Returns null for "Contact Sales" plans.
 */
export function getPlanPrice(
  plan: PricingPlan,
  interval: 'monthly' | 'yearly',
  currency: Currency = 'INR'
): number | null {
  if (currency === 'USD') {
    return interval === 'monthly'
      ? (plan.monthlyPriceUSD ?? plan.monthlyPrice)
      : (plan.yearlyPriceUSD ?? plan.yearlyPrice);
  }
  return interval === 'monthly' ? plan.monthlyPrice : plan.yearlyPrice;
}

/**
 * Format a price in INR (₹) or USD ($).
 */
export function formatPrice(price: number | null, currency: Currency = 'INR'): string {
  if (price === null) return 'Custom';
  if (price === 0) return currency === 'USD' ? '$0' : '₹0';
  if (currency === 'USD') {
    return `$${price.toLocaleString('en-US')}`;
  }
  return `₹${price.toLocaleString('en-IN')}`;
}

/**
 * Calculate savings percentage between monthly and yearly billing.
 */
export function calculateSavings(plan: PricingPlan, currency: Currency = 'INR'): number | null {
  const mPrice = getPlanPrice(plan, 'monthly', currency);
  const yPrice = getPlanPrice(plan, 'yearly', currency);
  if (!mPrice || !yPrice) return null;
  const monthlyTotal = mPrice * 12;
  const savings = ((monthlyTotal - yPrice) / monthlyTotal) * 100;
  return Math.round(savings);
}
