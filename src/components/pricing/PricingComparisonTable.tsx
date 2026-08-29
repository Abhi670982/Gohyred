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
  Info,
  SlidersHorizontal,
  Crown,
  Feather,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from '@/components/ui/tooltip';
import { PricingBadge } from './PricingBadge';
import { CurrencyToggle } from './CurrencyToggle';
import { cn } from '@/lib/utils';
import { COMPARISON_ROWS, PLANS, formatPrice, getPlanPrice } from '@/lib/plans';
import { useCurrency } from '@/hooks/use-currency';
import { useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

interface PricingComparisonTableProps {
  currentPlanId?: string;
  className?: string;
}

const CATEGORY_CONFIG: Record<string, { icon: any; label: string; desc: string }> = {
  'Job Discovery': {
    icon: Compass,
    label: 'Job Discovery',
    desc: 'Daily job openings access, search limits, and skill matching',
  },
  'Resume & AI': {
    icon: FileText,
    label: 'Resume & AI Intelligence',
    desc: 'Resume parsing, ATS score checks, and weekly AI insights',
  },
  Productivity: {
    icon: BookmarkCheck,
    label: 'Productivity & Tracking',
    desc: 'Application tracking and saved jobs capacity',
  },
};

const PLAN_HEADER_ICONS: Record<string, any> = {
  free: Feather,
  pro_monthly: Zap,
  pro_yearly: Crown,
};

type ColumnKey = 'free' | 'pro_monthly' | 'pro_yearly' | null;

export function PricingComparisonTable({ currentPlanId, className }: PricingComparisonTableProps) {
  const { currency } = useCurrency();
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [hoveredColumn, setHoveredColumn] = useState<ColumnKey>(null);

  const freePlan = PLANS.find((p) => p.id === 'free')!;
  const proMonthlyPlan = PLANS.find((p) => p.id === 'pro_monthly')!;
  const proYearlyPlan = PLANS.find((p) => p.id === 'pro_yearly')!;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const categories = ['Job Discovery', 'Resume & AI', 'Productivity'];

  const initiateCheckout = useCallback(async (interval: 'monthly' | 'yearly') => {
    setCheckoutLoading(interval);
    try {
      const response = await fetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: interval }),
      });

      const contentType = response.headers.get('content-type') || '';
      let data: any;
      if (contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        try { data = JSON.parse(text); } catch { data = { success: false, error: 'Unexpected response from server.' }; }
      }

      if (!response.ok || !data.success) {
        if (response.status === 401 || data.code === 'UNAUTHENTICATED' || (data.error && data.error.includes('sign in'))) {
          sessionStorage.setItem('pending_checkout_plan', interval);
          toast.info('Please sign in or create an account to upgrade to Pro.');
          router.push(`/sign-in?redirect_url=${encodeURIComponent('/pricing')}`);
          return;
        }
        throw new Error(data.error || 'Unable to start checkout. Please try again.');
      }

      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        throw new Error('Checkout URL was not returned by the payment gateway.');
      }
    } catch (err: any) {
      console.error('[Upgrade Error]:', err);
      toast.error(err.message || 'Unable to start checkout. Please try again.');
    } finally {
      setCheckoutLoading(null);
    }
  }, [router]);

  const handlePlanClick = useCallback(
    (planId: string) => {
      if (currentPlanId === planId) return;

      if (planId === 'free') {
        router.push(isSignedIn ? '/dashboard' : '/sign-in');
        return;
      }

      // Determine interval from planId and initiate Dodo checkout
      const interval = planId === 'pro_yearly' ? 'yearly' : 'monthly';
      initiateCheckout(interval);
    },
    [currentPlanId, isSignedIn, router, initiateCheckout]
  );

  // High-contrast, theme-resilient cell renderer for both light and dark mode
  const renderCellValue = (val: boolean | string, colKey: 'free' | 'pro_monthly' | 'pro_yearly') => {
    const isProYearly = colKey === 'pro_yearly';

    // Included Checkmark Circle
    if (val === true || val === 'Included') {
      return (
        <div className="flex items-center justify-center">
          <div
            className={cn(
              'w-4 h-4 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition-transform hover:scale-105 shadow-2xs',
              isProYearly
                ? 'bg-emerald-600 dark:bg-emerald-500 text-white shadow-emerald-500/20'
                : 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
            )}
          >
            <Check className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5 stroke-[2.5]" />
          </div>
        </div>
      );
    }

    // Not Included Dash
    if (val === false || val === 'Not included') {
      return (
        <div className="flex items-center justify-center text-muted-foreground/60">
          <Minus className="w-3 h-3 opacity-60" />
        </div>
      );
    }

    // Gated Badge
    if (val === 'Gated' || val === 'Locked/Gated') {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] sm:text-[11px] font-medium bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/30">
            <Lock className="w-2.5 h-2.5 text-amber-700 dark:text-amber-400" />
            Gated
          </span>
        </div>
      );
    }

    const str = String(val);
    const isUnlimited = str.toLowerCase().includes('unlimited');

    if (isUnlimited) {
      return (
        <div className="flex items-center justify-center">
          <span className="inline-flex items-center justify-center px-1.5 sm:px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-extrabold bg-primary/10 text-primary border border-primary/25 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-500/40 shadow-xs">
            Unlimited
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center justify-center text-center">
        <span
          className={cn(
            'inline-block text-[10px] sm:text-sm font-semibold transition-colors leading-tight',
            isProYearly
              ? 'text-foreground dark:text-white font-extrabold'
              : 'text-foreground/90 dark:text-foreground font-medium'
          )}
        >
          {str}
        </span>
      </div>
    );
  };

  return (
    <TooltipProvider delayDuration={150}>
      <section className={cn('py-8 sm:py-12 relative overflow-hidden', className)} id="comparison">


        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 relative z-10">
          {/* Header Title Section */}
          <div className="text-center mb-6 sm:mb-12">
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="inline-flex items-center gap-2 bg-primary/10 dark:bg-primary/15 border border-primary/30 text-primary text-xs sm:text-sm font-semibold px-4 py-1.5 rounded-full mb-3 shadow-2xs"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Compare Plans</span>
            </motion.div>

            <motion.h2
              initial={{ opacity: 0, y: 6 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="text-2xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground"
            >
              Plan Features &amp; <span className="gradient-brand-text">Limits</span>
            </motion.h2>

            <motion.p
              initial={{ opacity: 0, y: 6 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.04 }}
              className="text-muted-foreground text-xs sm:text-base max-w-xl mx-auto leading-relaxed mt-2"
            >
              Detailed breakdown of features, quotas, and limits across all plans.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 6 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: 0.06 }}
              className="mt-5 flex justify-center"
            >
              <CurrencyToggle />
            </motion.div>
          </div>

          {/* ── MOBILE VIEW: UNIFIED COMPACT COMPARISON MATRIX (< sm) ── */}
          <div className="sm:hidden">
            <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-xs text-xs">
              {/* Integrated Mobile Table Header Row (Plan Icons, Names, Prices & Action Buttons) */}
              <div className="grid grid-cols-12 bg-muted/70 dark:bg-muted/40 border-b border-border p-2.5 items-end text-center gap-1">
                {/* Column 1: Feature Header Title (4 cols) */}
                <div className="col-span-4 text-left font-extrabold uppercase tracking-wider text-foreground text-[10px] pb-1 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>Features</span>
                </div>

                {/* Column 2: Free Plan Header (2 cols) */}
                <div className="col-span-2 flex flex-col items-center justify-end px-0.5">
                  <span className="text-[10px] font-extrabold text-foreground uppercase tracking-tight">Free</span>
                  <span className="text-[11px] font-black text-foreground">
                    {formatPrice(getPlanPrice(freePlan, 'monthly', currency), currency)}
                  </span>
                  <Button
                    size="sm"
                    variant={currentPlanId === 'free' ? 'secondary' : 'outline'}
                    disabled={currentPlanId === 'free'}
                    onClick={() => handlePlanClick('free')}
                    className="w-full text-[9px] font-bold h-6 mt-1.5 px-0.5 rounded-md"
                  >
                    {currentPlanId === 'free' ? 'Current' : 'Free'}
                  </Button>
                </div>

                {/* Column 3: Pro Monthly Header (3 cols) */}
                <div className="col-span-3 flex flex-col items-center justify-end px-0.5">
                  <span className="text-[10px] font-extrabold text-foreground uppercase tracking-tight">Monthly</span>
                  <span className="text-[11px] font-black text-foreground">
                    {formatPrice(getPlanPrice(proMonthlyPlan, 'monthly', currency), currency)}
                  </span>
                  <Button
                    size="sm"
                    variant={currentPlanId === 'pro_monthly' ? 'secondary' : 'outline'}
                    disabled={currentPlanId === 'pro_monthly' || checkoutLoading !== null}
                    onClick={() => handlePlanClick('pro_monthly')}
                    className="w-full text-[9px] font-bold h-6 mt-1.5 px-0.5 rounded-md border-primary/30 text-primary"
                  >
                    {checkoutLoading === 'monthly' ? '...' : currentPlanId === 'pro_monthly' ? 'Current' : 'Upgrade'}
                  </Button>
                </div>

                {/* Column 4: Pro Yearly Header (3 cols - Featured Accent) */}
                <div className="col-span-3 flex flex-col items-center justify-end px-0.5 bg-primary/10 dark:bg-primary/20 border border-primary/30 rounded-lg py-1 relative">
                  <PricingBadge label="Best Value" variant="popular" className="text-[7px] py-0 px-1 font-extrabold mb-0.5 inline-block" />
                  <span className="text-[10px] font-black gradient-brand-text uppercase tracking-tight">Yearly</span>
                  <span className="text-[11px] font-black text-foreground">
                    {formatPrice(getPlanPrice(proYearlyPlan, 'yearly', currency), currency)}
                  </span>
                  <Button
                    size="sm"
                    disabled={currentPlanId === 'pro_yearly' || checkoutLoading !== null}
                    onClick={() => handlePlanClick('pro_yearly')}
                    className="w-full text-[9px] font-bold h-6 mt-1 px-0.5 rounded-md gradient-brand text-white border-0 shadow-2xs"
                  >
                    {checkoutLoading === 'yearly' ? '...' : currentPlanId === 'pro_yearly' ? 'Current' : 'Upgrade'}
                  </Button>
                </div>
              </div>

              {/* Category Sections & Feature Item Rows */}
              <div className="divide-y divide-border/30">
                {categories.map((category) => {
                  const catMeta = CATEGORY_CONFIG[category];
                  const CategoryIcon = catMeta.icon;
                  const categoryRows = COMPARISON_ROWS.filter((r) => r.category === category);

                  return (
                    <Fragment key={category}>
                      {/* Section Category Header */}
                      <div className="bg-muted/40 dark:bg-muted/25 px-2.5 py-1.5 flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-foreground border-t border-border/50">
                        <CategoryIcon className="w-3 h-3 text-primary shrink-0" />
                        <span>{catMeta.label}</span>
                      </div>

                      {/* Feature Item Rows */}
                      {categoryRows.map((row, idx) => (
                        <div
                          key={row.feature}
                          className={cn(
                            'grid grid-cols-12 items-center px-2.5 py-2 text-xs transition-colors gap-0.5',
                            idx % 2 === 1 ? 'bg-muted/[0.03] dark:bg-muted/[0.015]' : 'bg-transparent'
                          )}
                        >
                          {/* Feature Name & Tooltip (4 columns) */}
                          <div className="col-span-4 flex items-center gap-1 pr-1">
                            <span className="text-[10.5px] font-medium text-foreground leading-tight">
                              {row.feature}
                            </span>
                            {row.description && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    className="text-muted-foreground/70 hover:text-foreground focus:outline-none shrink-0"
                                    aria-label={`Info for ${row.feature}`}
                                  >
                                    <Info className="w-3 h-3" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[190px] text-[10px]">
                                  {row.description}
                                </TooltipContent>
                              </Tooltip>
                            )}
                          </div>

                          {/* Free Plan Value (2 columns) */}
                          <div className="col-span-2 text-center flex justify-center">
                            {renderCellValue(row.free, 'free')}
                          </div>

                          {/* Pro Monthly Value (3 columns) */}
                          <div className="col-span-3 text-center flex justify-center">
                            {renderCellValue(row.pro_monthly, 'pro_monthly')}
                          </div>

                          {/* Pro Yearly Value (3 columns - Highlighted Accent Box) */}
                          <div className="col-span-3 text-center flex justify-center bg-primary/[0.05] dark:bg-primary/[0.1] rounded-md py-0.5 px-0.5 border border-primary/20">
                            {renderCellValue(row.pro_yearly, 'pro_yearly')}
                          </div>
                        </div>
                      ))}
                    </Fragment>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ── DESKTOP/TABLET VIEW: SIDE-BY-SIDE TABLE (sm+) ── */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.25 }}
            className="hidden sm:block rounded-2xl border border-border bg-card shadow-sm overflow-hidden"
          >
            <div
              ref={scrollContainerRef}
              className="overflow-x-auto scrollbar-thin scrollbar-thumb-border scrollbar-track-transparent"
            >
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                {/* Header Columns */}
                <thead>
                  <tr className="border-b border-border bg-muted/40 dark:bg-muted/20">
                    {/* Features Header (Well-proportioned Left Header Card) */}
                    <th
                      data-col="sticky"
                      className="p-5 sm:p-6 w-[34%] min-w-[220px] align-middle bg-card border-r border-border sticky left-0 z-20 shadow-[4px_0_12px_rgba(0,0,0,0.03)]"
                    >
                      <div className="flex flex-col justify-center space-y-2">
                        <div className="w-9 h-9 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary shadow-2xs">
                          <ShieldCheck className="w-5 h-5 text-primary" />
                        </div>
                        <h3 className="text-base sm:text-lg font-extrabold uppercase tracking-wide text-foreground">
                          Features &amp; Limits
                        </h3>
                        <p className="text-xs text-muted-foreground font-normal leading-relaxed">
                          Hover over <Info className="w-3.5 h-3.5 inline text-muted-foreground/80 mx-0.5" /> for detailed descriptions.
                        </p>
                      </div>
                    </th>

                    {/* Free Column */}
                    <th
                      data-col="free"
                      onMouseEnter={() => setHoveredColumn('free')}
                      onMouseLeave={() => setHoveredColumn(null)}
                      className={cn(
                        'p-5 sm:p-6 w-[22%] min-w-[170px] align-bottom border-l border-border text-center transition-colors',
                        hoveredColumn === 'free' && 'bg-muted/30'
                      )}
                    >
                      <div className="flex flex-col items-center">
                        <div className="w-9 h-9 rounded-xl bg-muted border border-border flex items-center justify-center text-foreground mb-2 shadow-2xs">
                          <Feather className="w-4.5 h-4.5" />
                        </div>
                        <span className="text-base font-extrabold text-foreground uppercase tracking-wide">
                          Free
                        </span>
                        <div className="mt-1 mb-3 text-center">
                          <span className="text-2xl sm:text-3xl font-black text-foreground">
                            {formatPrice(getPlanPrice(freePlan, 'monthly', currency), currency)}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium"> / forever</span>
                        </div>
                        <Button
                          variant={currentPlanId === 'free' ? 'secondary' : 'outline'}
                          size="sm"
                          disabled={currentPlanId === 'free'}
                          onClick={() => handlePlanClick('free')}
                          className="w-full max-w-[140px] rounded-xl text-xs sm:text-sm font-semibold h-9 transition-all px-3"
                        >
                          {currentPlanId === 'free' ? 'Current Plan' : 'Get Free'}
                        </Button>
                      </div>
                    </th>

                    {/* Pro Monthly Column */}
                    <th
                      data-col="pro_monthly"
                      onMouseEnter={() => setHoveredColumn('pro_monthly')}
                      onMouseLeave={() => setHoveredColumn(null)}
                      className={cn(
                        'p-5 sm:p-6 w-[22%] min-w-[170px] align-bottom border-l border-border text-center transition-colors',
                        hoveredColumn === 'pro_monthly' && 'bg-primary/[0.03]'
                      )}
                    >
                      <div className="flex flex-col items-center">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary mb-2 shadow-2xs">
                          <Zap className="w-4.5 h-4.5" />
                        </div>
                        <span className="text-base font-extrabold text-foreground uppercase tracking-wide">
                          Pro Monthly
                        </span>
                        <div className="mt-1 mb-3 text-center">
                          <span className="text-2xl sm:text-3xl font-black text-foreground">
                            {formatPrice(getPlanPrice(proMonthlyPlan, 'monthly', currency), currency)}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium"> / mo</span>
                        </div>
                        <Button
                          variant={currentPlanId === 'pro_monthly' ? 'secondary' : 'outline'}
                          size="sm"
                          disabled={currentPlanId === 'pro_monthly' || checkoutLoading !== null}
                          onClick={() => handlePlanClick('pro_monthly')}
                          className="w-full max-w-[140px] rounded-xl text-xs sm:text-sm font-semibold h-9 border-primary/30 text-primary hover:bg-primary/10 transition-all px-3"
                        >
                          {checkoutLoading === 'monthly' ? 'Processing...' : currentPlanId === 'pro_monthly' ? 'Current Plan' : 'Upgrade Monthly'}
                        </Button>
                      </div>
                    </th>

                    {/* Pro Yearly Column (Featured) */}
                    <th
                      data-col="pro_yearly"
                      onMouseEnter={() => setHoveredColumn('pro_yearly')}
                      onMouseLeave={() => setHoveredColumn(null)}
                      className={cn(
                        'p-5 sm:p-6 w-[22%] min-w-[170px] align-bottom border-l border-border bg-primary/[0.03] text-center relative transition-colors',
                        hoveredColumn === 'pro_yearly' && 'bg-primary/[0.07]'
                      )}
                    >
                      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-primary via-indigo-500 to-purple-500" />

                      <div className="flex flex-col items-center">
                        <PricingBadge
                          label="Best Value"
                          variant="popular"
                          className="mb-1.5 text-[10px] py-0.5 px-2.5 uppercase tracking-wider font-extrabold shadow-2xs"
                        />

                        <div className="w-9 h-9 rounded-xl gradient-brand flex items-center justify-center text-white mb-2 shadow-2xs">
                          <Crown className="w-4.5 h-4.5" />
                        </div>

                        <span className="text-base font-black gradient-brand-text uppercase tracking-wide">
                          Pro Yearly
                        </span>

                        <div className="mt-1 mb-3 text-center">
                          <span className="text-2xl sm:text-3xl font-black text-foreground">
                            {formatPrice(getPlanPrice(proYearlyPlan, 'yearly', currency), currency)}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium"> / yr</span>
                        </div>

                        <Button
                          size="sm"
                          disabled={currentPlanId === 'pro_yearly' || checkoutLoading !== null}
                          onClick={() => handlePlanClick('pro_yearly')}
                          className="w-full max-w-[140px] rounded-xl text-xs sm:text-sm font-bold h-9 gradient-brand text-white border-0 shadow-xs hover:opacity-95 transition-all px-3"
                        >
                          {checkoutLoading === 'yearly' ? 'Processing...' : currentPlanId === 'pro_yearly' ? 'Current Plan' : 'Upgrade Yearly'}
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
                        {/* Category Section Header Row */}
                        <tr className="border-t border-b border-border/80 bg-muted/60 dark:bg-muted/40">
                          <td className="py-2 sm:py-2.5 px-3.5 sm:px-4 bg-card border-r border-border sticky left-0 z-10 shadow-[4px_0_12px_rgba(0,0,0,0.02)]">
                            <div className="flex items-center gap-2">
                              <CategoryIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                                {catMeta.label}
                              </span>
                            </div>
                          </td>

                          <td colSpan={3} className="py-2 sm:py-2.5 px-3.5 sm:px-4 bg-muted/40 dark:bg-muted/20">
                            {catMeta.desc && (
                              <span className="text-[11px] sm:text-xs text-muted-foreground font-normal">
                                {catMeta.desc}
                              </span>
                            )}
                          </td>
                        </tr>

                        {/* Feature Rows */}
                        {categoryRows.map((row, idx) => (
                          <tr
                            key={row.feature}
                            className={cn(
                              'border-b border-border/40 transition-colors',
                              idx % 2 === 1 ? 'bg-muted/[0.03] dark:bg-muted/[0.015]' : 'bg-transparent',
                              'hover:bg-primary/[0.02]'
                            )}
                          >
                            {/* Feature Label + Info Tooltip */}
                            <td className="py-2.5 sm:py-3 px-3.5 sm:px-4 bg-card border-r border-border sticky left-0 z-10 shadow-[4px_0_12px_rgba(0,0,0,0.02)]">
                              <div className="flex items-center gap-1.5">
                                <span className="text-foreground font-medium text-xs sm:text-sm">{row.feature}</span>
                                {row.description && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        className="text-muted-foreground/70 hover:text-foreground focus:outline-none transition-colors p-0.5 rounded"
                                        aria-label={`Info for ${row.feature}`}
                                      >
                                        <Info className="w-3.5 h-3.5" />
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent side="right" className="max-w-[240px] text-xs font-normal">
                                      {row.description}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                            </td>

                            {/* Free Cell */}
                            <td
                              onMouseEnter={() => setHoveredColumn('free')}
                              onMouseLeave={() => setHoveredColumn(null)}
                              className={cn(
                                'py-2.5 sm:py-3 px-3 sm:px-4 border-l border-border/50 text-center transition-colors',
                                hoveredColumn === 'free' && 'bg-muted/20'
                              )}
                            >
                              {renderCellValue(row.free, 'free')}
                            </td>

                            {/* Pro Monthly Cell */}
                            <td
                              onMouseEnter={() => setHoveredColumn('pro_monthly')}
                              onMouseLeave={() => setHoveredColumn(null)}
                              className={cn(
                                'py-2.5 sm:py-3 px-3 sm:px-4 border-l border-border/50 text-center transition-colors',
                                hoveredColumn === 'pro_monthly' && 'bg-primary/[0.03]'
                              )}
                            >
                              {renderCellValue(row.pro_monthly, 'pro_monthly')}
                            </td>

                            {/* Pro Yearly Cell */}
                            <td
                              onMouseEnter={() => setHoveredColumn('pro_yearly')}
                              onMouseLeave={() => setHoveredColumn(null)}
                              className={cn(
                                'py-2.5 sm:py-3 px-3 sm:px-4 border-l border-border/50 bg-primary/[0.02] text-center transition-colors',
                                hoveredColumn === 'pro_yearly' && 'bg-primary/[0.06]'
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
    </TooltipProvider>
  );
}
