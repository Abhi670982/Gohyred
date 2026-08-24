'use client';

import { useState, useCallback, useRef, Fragment } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Minus,
  Lock,
  Sparkles,
  Compass,
  FileText,
  BookmarkCheck,
  Zap,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PricingBadge } from './PricingBadge';
import { ProComingSoonModal } from './ProComingSoonModal';
import { cn } from '@/lib/utils';
import { COMPARISON_ROWS, PLANS, formatPrice } from '@/lib/plans';
import { useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';

interface PricingComparisonTableProps {
  currentPlanId?: string;
  className?: string;
}

const CATEGORY_CONFIG: Record<string, { icon: any; label: string; desc: string }> = {
  'Job Discovery': {
    icon: Compass,
    label: 'Job Discovery',
    desc: 'Daily Job Openings, portal coverage, and smart AI matching limits',
  },
  'Resume & AI': {
    icon: FileText,
    label: 'Resume & AI Intelligence',
    desc: 'Resume parsing, ATS Score evaluation, and weekly AI insights',
  },
  Productivity: {
    icon: BookmarkCheck,
    label: 'Productivity & Tracking',
    desc: 'Application management and Saved Jobs limits',
  },
};

type ColumnKey = 'free' | 'pro_monthly' | 'pro_yearly' | null;

export function PricingComparisonTable({ currentPlanId, className }: PricingComparisonTableProps) {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [comingSoonOpen, setComingSoonOpen] = useState(false);
  const [selectedPlanName, setSelectedPlanName] = useState<string>('Pro Plan');
  const [hoveredColumn, setHoveredColumn] = useState<ColumnKey>(null);

  // Ref for table scroll container
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Categories in explicit order
  const categories = ['Job Discovery', 'Resume & AI', 'Productivity'];

  const handlePlanClick = useCallback(
    (planId: string) => {
      if (currentPlanId === planId) return;

      if (planId === 'free') {
        router.push(isSignedIn ? '/dashboard' : '/sign-in');
        return;
      }

      // Pro Monthly / Pro Yearly
      const targetPlan = PLANS.find((p) => p.id === planId);
      setSelectedPlanName(targetPlan?.name || 'Pro Plan');
      setComingSoonOpen(true);
    },
    [currentPlanId, isSignedIn, router]
  );

  // Render formatted cell values matching strict data & UI specifications
  const renderCellValue = (val: boolean | string, colKey: 'free' | 'pro_monthly' | 'pro_yearly') => {
    const isProYearly = colKey === 'pro_yearly';
    const isProMonthly = colKey === 'pro_monthly';

    if (val === true || val === 'Included') {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-1 rounded-full text-xs sm:text-sm font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-2xs">
            <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
            Included
          </span>
        </div>
      );
    }

    if (val === false || val === 'Not included') {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium text-muted-foreground bg-muted/60 dark:bg-muted/40 border border-border/60">
            <Minus className="w-3.5 h-3.5 text-muted-foreground/70" />
            Not included
          </span>
        </div>
      );
    }

    if (val === 'Gated' || val === 'Locked/Gated') {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30">
            <Lock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            Gated
          </span>
        </div>
      );
    }

    // String values (e.g. "50/day", "200/day", "250/day", "Unlimited", "20 total")
    const str = String(val);
    const isUnlimited = str.toLowerCase().includes('unlimited');

    if (isUnlimited) {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center justify-center px-2.5 sm:px-3.5 py-1 rounded-full text-xs sm:text-sm font-bold bg-primary/15 text-foreground dark:text-white border border-primary/30 shadow-xs">
            Unlimited
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center">
        <span
          className={cn(
            'inline-block text-xs sm:text-sm md:text-base px-2.5 sm:px-3.5 py-1 rounded-full text-center transition-all duration-150',
            isProYearly
              ? 'bg-primary/15 text-foreground dark:text-white font-black border border-primary/30 shadow-xs ring-1 ring-primary/20'
              : isProMonthly
              ? 'bg-primary/10 text-foreground dark:text-white font-bold border border-primary/20'
              : 'bg-muted/80 dark:bg-muted/60 text-foreground dark:text-white border border-border/60 font-semibold'
          )}
        >
          {str}
        </span>
      </div>
    );
  };

  return (
    <section className={cn('py-12 sm:py-16 relative overflow-hidden', className)} id="comparison">
      {/* Background ambient glow effects */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[800px] h-[450px] bg-gradient-to-tr from-primary/10 via-indigo-500/5 to-purple-500/10 rounded-full blur-3xl opacity-60 dark:opacity-40" />
      </div>

      <ProComingSoonModal
        open={comingSoonOpen}
        onClose={() => setComingSoonOpen(false)}
        planName={selectedPlanName}
      />

      <div className="max-w-[92rem] xl:max-w-[96rem] mx-auto px-3 sm:px-6 lg:px-8 xl:px-12 relative z-10">
        {/* Header Title Section */}
        <div className="text-center mb-10 sm:mb-14">
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="inline-flex items-center gap-2 bg-primary/10 dark:bg-primary/15 border border-primary/35 dark:border-primary/30 text-primary text-xs font-semibold px-4 py-1.5 rounded-full mb-4 shadow-2xs hover:bg-primary/15 dark:hover:bg-primary/25 hover:border-primary/60 dark:hover:border-primary/50 hover:-translate-y-0.5 hover:shadow-md hover:shadow-primary/15 transition-all duration-200 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            Full Plan Breakdown
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 8 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight mb-3 sm:mb-4 text-foreground"
          >
            Compare Plan <span className="gradient-brand-text">Features &amp; Limits</span>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 8 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.05 }}
            className="text-muted-foreground text-xs sm:text-base max-w-2xl mx-auto leading-relaxed"
          >
            Transparent comparison of job quotas, AI features, and limits across all Gohyred plans.
          </motion.p>
        </div>

        {/* ── MOBILE VIEW: STACKED PLAN CONTAINERS (Shown on phone screens < sm) ── */}
        <div className="sm:hidden space-y-6">
          {PLANS.map((plan) => {
            const isProYearly = plan.id === 'pro_yearly';
            const isProMonthly = plan.id === 'pro_monthly';
            const planKey = plan.id as 'free' | 'pro_monthly' | 'pro_yearly';
            const price = plan.id === 'pro_yearly' ? plan.yearlyPrice : plan.monthlyPrice;

            return (
              <div
                key={plan.id}
                className={cn(
                  'rounded-3xl border bg-card/90 dark:bg-card/70 backdrop-blur-2xl p-5 relative overflow-hidden transition-all duration-200 shadow-md',
                  isProYearly
                    ? 'border-primary/50 dark:border-primary/40 shadow-primary/10 ring-1 ring-primary/20'
                    : 'border-border/80 dark:border-white/10'
                )}
              >
                {isProYearly && (
                  <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-primary via-indigo-500 to-purple-500" />
                )}

                {/* Plan Header Info */}
                <div className="flex items-start justify-between gap-3 mb-4 pb-4 border-b border-border/60">
                  <div>
                    {isProYearly && (
                      <PricingBadge label="Best Value" variant="popular" className="mb-1.5 text-[10px] py-0.5 px-2.5 font-extrabold" />
                    )}
                    <h3 className={cn('text-lg font-black uppercase tracking-wide', isProYearly ? 'gradient-brand-text' : 'text-foreground')}>
                      {plan.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                      {plan.description}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-2xl font-black text-foreground">
                      {formatPrice(price)}
                    </div>
                    <span className="text-[11px] text-muted-foreground font-medium block">
                      {plan.id === 'free'
                        ? '/ forever'
                        : plan.id === 'pro_yearly'
                        ? '/ year'
                        : '/ month'}
                    </span>
                    {plan.id !== 'free' && (
                      <span className="text-[10px] text-muted-foreground/80 font-normal block">+ Additional Charges</span>
                    )}
                  </div>
                </div>

                {/* CTA Action Button */}
                <Button
                  size="sm"
                  variant={currentPlanId === plan.id ? 'secondary' : isProYearly ? 'default' : 'outline'}
                  disabled={currentPlanId === plan.id}
                  onClick={() => handlePlanClick(plan.id)}
                  className={cn(
                    'w-full rounded-xl text-xs font-bold h-10 mb-5 shadow-xs',
                    isProYearly && 'gradient-brand text-white border-0 shadow-md shadow-primary/30'
                  )}
                >
                  {currentPlanId === plan.id ? 'Current Plan' : plan.buttonText}
                </Button>

                {/* Feature List Grouped by Categories */}
                <div className="space-y-4">
                  {categories.map((category) => {
                    const catMeta = CATEGORY_CONFIG[category];
                    const CategoryIcon = catMeta.icon;
                    const categoryRows = COMPARISON_ROWS.filter((r) => r.category === category);

                    return (
                      <div key={category} className="space-y-2">
                        {/* Mobile Category Subheading */}
                        <div className="flex items-center gap-2 py-1 text-xs font-extrabold uppercase tracking-wider text-foreground dark:text-white border-b border-border/40">
                          <CategoryIcon className="w-3.5 h-3.5 text-foreground dark:text-white shrink-0" />
                          <span>{catMeta.label}</span>
                        </div>

                        {/* Feature Value Rows */}
                        <div className="divide-y divide-border/30">
                          {categoryRows.map((row) => {
                            const val = row[planKey];

                            return (
                              <div key={row.feature} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                                <div className="flex items-center gap-2 font-medium text-foreground/90">
                                  <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-primary to-indigo-500 shrink-0" />
                                  <span>{row.feature}</span>
                                </div>
                                <div className="shrink-0">{renderCellValue(val, planKey)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* ── DESKTOP/TABLET VIEW: SIDE-BY-SIDE COMPARISON TABLE (Shown on sm+ screens) ── */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.3 }}
          className="hidden sm:block rounded-3xl border border-border/80 dark:border-white/10 bg-card/80 dark:bg-card/60 backdrop-blur-2xl shadow-[0_20px_50px_rgba(0,0,0,0.12)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)] overflow-hidden relative"
        >
          <div
            ref={scrollContainerRef}
            className="overflow-x-auto scrollbar-thin scrollbar-thumb-border/60 scrollbar-track-transparent"
          >
            <table className="w-full min-w-[650px] sm:min-w-[760px] border-collapse text-left">
              {/* Header Columns (Card-Style Header Cards) */}
              <thead>
                <tr className="border-b border-border/80 bg-muted/30 dark:bg-muted/15">
                  {/* Features Column Label */}
                  <th
                    data-col="sticky"
                    className="p-2.5 sm:p-7 w-[32%] max-w-[130px] sm:w-[32%] sm:max-w-none min-w-[115px] sm:min-w-[220px] align-bottom bg-card/98 dark:bg-card/95 backdrop-blur-md sticky left-0 z-20 border-r border-border/70 dark:border-border/60 shadow-[6px_0_16px_rgba(0,0,0,0.06)]"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-sm font-extrabold uppercase tracking-wider text-foreground">
                        <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shadow-xs shrink-0">
                          <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary" />
                        </div>
                        <span>Feature Matrix</span>
                      </div>
                      <p className="text-[10px] sm:text-xs text-muted-foreground font-normal leading-relaxed hidden sm:block">
                        All plans include core job search functionality.
                      </p>
                    </div>
                  </th>

                  {/* Free Plan Column */}
                  <th
                    data-col="free"
                    onMouseEnter={() => setHoveredColumn('free')}
                    onMouseLeave={() => setHoveredColumn(null)}
                    className={cn(
                      'p-3 sm:p-7 w-[22.6%] sm:w-[22%] min-w-[170px] sm:min-w-[180px] align-bottom border-l border-border/50 text-center transition-colors duration-200',
                      hoveredColumn === 'free' && 'bg-muted/40 dark:bg-muted/20'
                    )}
                  >
                    <div className="flex flex-col items-center">
                      <span className="text-sm sm:text-lg font-extrabold text-foreground uppercase tracking-wide">
                        Free
                      </span>
                      <div className="mt-1.5 mb-4 sm:mt-2 sm:mb-5">
                        <span className="text-2xl sm:text-4xl font-extrabold text-foreground tracking-tight">₹0</span>
                        <span className="text-[11px] sm:text-sm text-muted-foreground font-medium"> / forever</span>
                      </div>
                      <Button
                        variant={currentPlanId === 'free' ? 'secondary' : 'outline'}
                        size="sm"
                        disabled={currentPlanId === 'free'}
                        onClick={() => handlePlanClick('free')}
                        className="w-full sm:max-w-[145px] rounded-xl text-xs sm:text-sm font-semibold h-9 sm:h-10 transition-all hover:bg-muted/80 border-border/80 shadow-2xs whitespace-nowrap px-3"
                      >
                        {currentPlanId === 'free' ? 'Current Plan' : 'Get Started Free'}
                      </Button>
                    </div>
                  </th>

                  {/* Pro Monthly Column */}
                  <th
                    data-col="pro_monthly"
                    onMouseEnter={() => setHoveredColumn('pro_monthly')}
                    onMouseLeave={() => setHoveredColumn(null)}
                    className={cn(
                      'p-3 sm:p-7 w-[22.6%] sm:w-[22%] min-w-[170px] sm:min-w-[180px] align-bottom border-l border-border/50 text-center transition-colors duration-200',
                      hoveredColumn === 'pro_monthly' && 'bg-primary/[0.04]'
                    )}
                  >
                    <div className="flex flex-col items-center">
                      <span className="text-sm sm:text-lg font-extrabold text-foreground uppercase tracking-wide">
                        Pro Monthly
                      </span>
                      <div className="mt-1.5 mb-4 sm:mt-2 sm:mb-5 text-center">
                        <div className="flex items-baseline justify-center gap-1 flex-wrap">
                          <span className="text-2xl sm:text-4xl font-black text-foreground dark:text-white tracking-tight">₹117</span>
                          <span className="text-[11px] sm:text-sm text-muted-foreground font-medium">
                            / month <span className="text-[10px] sm:text-xs text-muted-foreground/80 font-normal block sm:inline">+ Additional Charges</span>
                          </span>
                        </div>
                      </div>
                      <Button
                        variant={currentPlanId === 'pro_monthly' ? 'secondary' : 'outline'}
                        size="sm"
                        disabled={currentPlanId === 'pro_monthly'}
                        onClick={() => handlePlanClick('pro_monthly')}
                        className="w-full sm:max-w-[145px] rounded-xl text-xs sm:text-sm font-semibold h-9 sm:h-10 border-primary/40 text-primary hover:bg-primary/10 hover:border-primary/60 shadow-xs transition-all whitespace-nowrap px-3"
                      >
                        {currentPlanId === 'pro_monthly' ? 'Current Plan' : 'Upgrade Monthly'}
                      </Button>
                    </div>
                  </th>

                  {/* Pro Yearly Column (Elevated Best Value Highlight Card) */}
                  <th
                    data-col="pro_yearly"
                    onMouseEnter={() => setHoveredColumn('pro_yearly')}
                    onMouseLeave={() => setHoveredColumn(null)}
                    className={cn(
                      'p-3 sm:p-7 w-[22.6%] sm:w-[24%] min-w-[170px] sm:min-w-[180px] align-bottom border-l border-r border-primary/40 bg-gradient-to-b from-primary/[0.1] via-primary/[0.04] to-transparent text-center relative transition-all duration-200',
                      hoveredColumn === 'pro_yearly' && 'bg-primary/[0.12]'
                    )}
                  >
                    {/* Top Ambient Glow Line */}
                    <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-primary via-indigo-500 to-purple-500" />
                    
                    <div className="flex flex-col items-center">
                      <PricingBadge label="Best Value" variant="popular" className="mb-1.5 sm:mb-2 text-[10px] sm:text-xs py-0.5 px-2.5 sm:px-3 uppercase tracking-wider font-extrabold shadow-xs" />
                      
                      <span className="text-sm sm:text-lg font-black gradient-brand-text uppercase tracking-wide">
                        Pro Yearly
                      </span>
                      
                      <div className="mt-1 mb-4 sm:mt-1.5 sm:mb-5 text-center">
                        <div className="flex items-baseline justify-center gap-1 flex-wrap">
                          <span className="text-2xl sm:text-4xl font-black text-foreground dark:text-white tracking-tight">₹1,179</span>
                          <span className="text-[11px] sm:text-sm text-muted-foreground font-medium">
                            / year <span className="text-[10px] sm:text-xs text-muted-foreground/80 font-normal block sm:inline">+ Additional Charges</span>
                          </span>
                        </div>
                      </div>

                      <Button
                        size="sm"
                        disabled={currentPlanId === 'pro_yearly'}
                        onClick={() => handlePlanClick('pro_yearly')}
                        className="w-full sm:max-w-[145px] rounded-xl text-xs sm:text-sm font-bold h-9 sm:h-10 gradient-brand text-white border-0 shadow-md shadow-primary/30 hover:shadow-lg hover:shadow-primary/40 hover:scale-[1.03] active:scale-[0.98] transition-all whitespace-nowrap px-3"
                      >
                        {currentPlanId === 'pro_yearly' ? 'Current Plan' : 'Upgrade Yearly'}
                      </Button>
                    </div>
                  </th>
                </tr>
              </thead>

              {/* Rows Grouped by Category */}
              <tbody>
                {categories.map((category) => {
                  const catMeta = CATEGORY_CONFIG[category] || {
                    icon: Sparkles,
                    label: category,
                    desc: '',
                  };
                  const CategoryIcon = catMeta.icon;
                  const categoryRows = COMPARISON_ROWS.filter((r) => r.category === category);

                  return (
                    <Fragment key={category}>
                      {/* Section Header Row */}
                      <tr className="border-t border-b border-border/80 bg-muted/30 dark:bg-muted/15">
                        {/* Sticky Category Label Column */}
                        <td className="py-2.5 sm:py-4 px-2.5 sm:px-7 bg-card/98 dark:bg-card/95 backdrop-blur-md sticky left-0 z-10 border-r border-border/70 dark:border-border/60 shadow-[6px_0_16px_rgba(0,0,0,0.04)]">
                          <div className="flex items-center gap-2 sm:gap-3">
                            <div className="w-5 h-5 sm:w-8 sm:h-8 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shadow-xs shrink-0">
                              <CategoryIcon className="w-3 h-3 sm:w-4.5 sm:h-4.5 text-primary" />
                            </div>
                            <span className="text-[11px] sm:text-sm md:text-base font-extrabold uppercase tracking-wider text-foreground whitespace-nowrap">
                              {catMeta.label}
                            </span>
                          </div>
                        </td>

                        {/* Category Divider Band Across Plan Columns */}
                        <td colSpan={3} className="py-2.5 sm:py-4 px-3 sm:px-7 bg-muted/40 dark:bg-muted/20">
                          {catMeta.desc && (
                            <span className="hidden sm:inline-block text-xs sm:text-sm text-muted-foreground font-normal">
                              — {catMeta.desc}
                            </span>
                          )}
                        </td>
                      </tr>

                      {/* Section Feature Rows */}
                      {categoryRows.map((row, idx) => (
                        <tr
                          key={row.feature}
                          className={cn(
                            'border-b border-border/40 transition-colors duration-150',
                            idx % 2 === 1 ? 'bg-muted/[0.04]' : 'bg-transparent',
                            'hover:bg-primary/[0.025]'
                          )}
                        >
                          {/* Feature Label (Sticky on mobile scroll) */}
                          <td className="py-3 sm:py-5 px-2.5 sm:px-7 text-xs sm:text-base font-semibold text-foreground bg-card/98 dark:bg-card/95 backdrop-blur-md sticky left-0 z-10 border-r border-border/70 dark:border-border/60 shadow-[6px_0_16px_rgba(0,0,0,0.04)]">
                            <div className="flex items-center gap-1.5 sm:gap-3">
                              <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-gradient-to-r from-primary to-indigo-500 shrink-0 shadow-2xs" />
                              <span className="leading-snug">{row.feature}</span>
                            </div>
                          </td>

                          {/* Free Column Cell */}
                          <td
                            onMouseEnter={() => setHoveredColumn('free')}
                            onMouseLeave={() => setHoveredColumn(null)}
                            className={cn(
                              'py-3 sm:py-5 px-2 sm:px-4 border-l border-border/40 text-center transition-colors duration-150',
                              hoveredColumn === 'free' && 'bg-muted/30 dark:bg-muted/15'
                            )}
                          >
                            {renderCellValue(row.free, 'free')}
                          </td>

                          {/* Pro Monthly Column Cell */}
                          <td
                            onMouseEnter={() => setHoveredColumn('pro_monthly')}
                            onMouseLeave={() => setHoveredColumn(null)}
                            className={cn(
                              'py-3 sm:py-5 px-2 sm:px-4 border-l border-border/40 text-center transition-colors duration-150',
                              hoveredColumn === 'pro_monthly' && 'bg-primary/[0.04]'
                            )}
                          >
                            {renderCellValue(row.pro_monthly, 'pro_monthly')}
                          </td>

                          {/* Pro Yearly Column Cell (Best Value backdrop) */}
                          <td
                            onMouseEnter={() => setHoveredColumn('pro_yearly')}
                            onMouseLeave={() => setHoveredColumn(null)}
                            className={cn(
                              'py-3 sm:py-5 px-2 sm:px-4 border-l border-r border-primary/20 bg-primary/[0.025] text-center transition-colors duration-150',
                              hoveredColumn === 'pro_yearly' && 'bg-primary/[0.08]'
                            )}
                          >
                            {renderCellValue(row.pro_yearly, 'pro_yearly')}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
