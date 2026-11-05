'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  TrendingUp, Briefcase, Bookmark, Eye,
  CheckCircle2, XCircle,
  Calendar, Star, ChevronRight, Zap, Code2, FileText, User,
  CreditCard, Send, FileCode,
  AlertTriangle, LogOut, RefreshCw, ShieldAlert
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PlanBadge } from '@/components/plans/PlanBadge';
import { UsageCard } from '@/components/plans/UsageCard';
import { UpgradeToProCard } from '@/components/plans/UpgradeToProCard';

import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer
} from 'recharts';
import { cn } from '@/lib/utils';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import {
  fetchDashboardData,
  DbUser, DbProfile
} from '@/lib/api-helper';
import { JOB_COVERAGE_LABEL } from '@/lib/ui-constants';
import { AuthRequiredView } from '@/components/auth-required-view';

function StatCard({ icon: Icon, label, value, change, color, href }: {
  icon: React.ElementType; label: string; value: string | number;
  change?: string; color: string; href?: string;
}) {
  const content = (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "20px" }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      whileHover={{ y: -2 }}
      className={cn(
        'card-premium p-5 group relative overflow-hidden',
        href && 'cursor-pointer card-hover'
      )}
    >
      {/* Subtle bg glow */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl"
        style={{ background: `radial-gradient(ellipse at top left, ${color}08, transparent 70%)` }} />

      <div className="relative z-10">
        <div className="flex items-start justify-between mb-4">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center transition-transform group-hover:scale-110 duration-300"
            style={{ backgroundColor: `${color}15` }}>
            <Icon className="w-5 h-5" style={{ color }} />
          </div>
          {change && (
            <span className="text-xs text-emerald-500 font-semibold flex items-center gap-0.5 bg-emerald-500/10 px-2 py-0.5 rounded-full">
              <TrendingUp className="w-3 h-3" />
              {change}
            </span>
          )}
        </div>
        <div className="text-2xl font-extrabold tabular-nums mb-0.5">{value}</div>
        <div className="text-xs text-muted-foreground font-medium">{label}</div>
      </div>
    </motion.div>
  );
  return href ? <Link href={href} className="block">{content}</Link> : content;
}

function StatCardSkeleton() {
  return (
    <div className="card-premium p-5 h-32 flex flex-col justify-between">
      <div className="flex justify-between">
        <Skeleton className="w-10 h-10 rounded-xl" />
        <Skeleton className="w-14 h-5 rounded-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="w-16 h-7 rounded-lg" />
        <Skeleton className="w-24 h-3.5 rounded" />
      </div>
    </div>
  );
}

function ActivitySkeleton() {
  return (
    <div className="flex items-center gap-3">
      <Skeleton className="w-9 h-9 rounded-xl flex-shrink-0" />
      <div className="flex-1 space-y-1.5">
        <Skeleton className="w-2/3 h-4 rounded" />
        <Skeleton className="w-1/3 h-3 rounded" />
      </div>
      <Skeleton className="w-16 h-4 rounded" />
    </div>
  );
}

function DashboardLoadingSkeleton() {
  return (
    <div className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5 animate-pulse">
      {/* Welcome Header Skeleton */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48 rounded-lg bg-muted/70 skeleton-shimmer" />
          <Skeleton className="h-4 w-32 rounded bg-muted/70 skeleton-shimmer" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-28 rounded-xl bg-muted/70 skeleton-shimmer" />
          <Skeleton className="h-9 w-32 rounded-xl bg-muted/70 skeleton-shimmer" />
        </div>
      </div>

      {/* Banner Skeleton */}
      <Skeleton className="h-32 w-full rounded-2xl bg-muted/70 skeleton-shimmer" />

      {/* Stats Grid Skeleton */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>

      {/* Chart + Intel Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card-premium p-5 h-64 flex flex-col justify-between">
          <div className="flex justify-between mb-5">
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-28 rounded bg-muted/70 skeleton-shimmer" />
              <Skeleton className="h-3 w-40 rounded bg-muted/70 skeleton-shimmer" />
            </div>
            <Skeleton className="h-5 w-20 rounded bg-muted/70 skeleton-shimmer" />
          </div>
          <Skeleton className="w-full h-40 rounded-xl bg-muted/70 skeleton-shimmer" />
        </div>
        <div className="card-premium p-5 h-64 flex flex-col justify-between">
          <div className="flex justify-between mb-4">
            <Skeleton className="h-4 w-32 rounded bg-muted/70 skeleton-shimmer" />
            <Skeleton className="h-3 w-12 rounded bg-muted/70 skeleton-shimmer" />
          </div>
          <div className="space-y-3 flex-1">
            <Skeleton className="h-10 w-full rounded-xl bg-muted/70 skeleton-shimmer" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-12 w-full rounded-xl bg-muted/70 skeleton-shimmer" />
              <Skeleton className="h-12 w-full rounded-xl bg-muted/70 skeleton-shimmer" />
            </div>
            <Skeleton className="h-8 w-full rounded-xl bg-muted/70 skeleton-shimmer" />
          </div>
        </div>
      </div>

      {/* Activity + Quick Links Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card-premium p-5 space-y-4">
          <div className="flex justify-between mb-4">
            <Skeleton className="h-4 w-28 rounded bg-muted/70 skeleton-shimmer" />
            <Skeleton className="h-3.5 w-16 rounded bg-muted/70 skeleton-shimmer" />
          </div>
          {Array.from({ length: 4 }).map((_, i) => (
            <ActivitySkeleton key={i} />
          ))}
        </div>
        <div className="card-premium p-5 space-y-3">
          <Skeleton className="h-4 w-24 rounded bg-muted/70 skeleton-shimmer mb-4" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 p-2">
              <Skeleton className="w-9 h-9 rounded-xl bg-muted/70 skeleton-shimmer flex-shrink-0" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="w-1/3 h-4 rounded bg-muted/70 skeleton-shimmer" />
                <Skeleton className="w-1/2 h-3 rounded bg-muted/70 skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Safe, non-sensitive blurred shell shown behind the login gate for guests.
// Mirrors the real Gohyred Dashboard composition with generic sample content
// only — never real user data. Blur is a UX effect, not a security boundary.
function DashboardBlurShell() {
  const statTiles = [
    { icon: Briefcase, label: 'Applications', value: '128', change: '+12%', color: '#6366f1' },
    { icon: Calendar, label: 'Interviews', value: '16', change: '+4', color: '#10b981' },
    { icon: Bookmark, label: 'Saved Jobs', value: '42', change: '+8', color: '#8b5cf6' },
    { icon: Eye, label: 'Profile Views', value: '1.2k', change: '+36%', color: '#f59e0b' },
  ];

  const recentActivity = [
    { title: 'Applied', sub: 'Frontend Developer · Acme Corp', color: '#6366f1' },
    { title: 'Interview', sub: 'Product Designer · Nimbus Inc', color: '#10b981' },
    { title: 'Saved', sub: 'Data Analyst · Vertex Labs', color: '#8b5cf6' },
    { title: 'Offer', sub: 'React Engineer · Brightpath', color: '#f59e0b' },
  ];

  const recommendations = ['Software Engineer', 'Product Manager', 'UX Designer'];

  return (
    <div className="space-y-5">
      {/* Greeting header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-60 rounded-lg bg-muted/70 skeleton-shimmer" />
          <div className="h-3.5 w-52 rounded bg-muted/50 skeleton-shimmer" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-32 rounded-xl bg-primary/15 border border-primary/20 skeleton-shimmer" />
          <div className="h-9 w-28 rounded-xl bg-muted/70 skeleton-shimmer" />
        </div>
      </div>

      {/* Stat cards — mirror the real StatCard layout with sample values */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {statTiles.map((t) => (
          <div key={t.label} className="card-premium p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: `${t.color}18` }}>
                <t.icon className="w-5 h-5" style={{ color: t.color }} />
              </div>
              <span className="text-[11px] font-semibold text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                {t.change}
              </span>
            </div>
            <div>
              <div className="text-xl font-extrabold tabular-nums">{t.value}</div>
              <div className="text-xs text-muted-foreground font-medium">{t.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Weekly activity + recent activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card-premium p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-4 w-32 rounded bg-muted/70" />
            <div className="h-4 w-20 rounded bg-muted/40" />
          </div>
          <div className="flex items-end gap-1.5 h-28">
            {[40, 65, 50, 80, 60, 95, 45, 72, 58, 88, 66, 90].map((h, i) => (
              <div key={i} className="flex-1 rounded-t bg-primary/25" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>

        <div className="card-premium p-5 space-y-4">
          <div className="h-4 w-36 rounded bg-muted/70" />
          {recentActivity.map((a, i) => (
            <div key={i} className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ backgroundColor: `${a.color}18` }}
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: a.color }} />
              </div>
              <div className="flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold" style={{ color: a.color }}>{a.title}</span>
                  <span className="w-24 h-2.5 rounded bg-muted/60" />
                </div>
                <div className="text-[10px] text-muted-foreground">{a.sub}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Recommended jobs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {recommendations.map((r) => (
          <div key={r} className="card-premium p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="w-9 h-9 rounded-lg bg-muted/60" />
              <div className="h-4 w-14 rounded-full bg-primary/15" />
            </div>
            <div className="h-3.5 w-2/3 rounded bg-muted/70" />
            <div className="flex gap-1.5">
              <div className="h-5 w-14 rounded-full bg-muted/40" />
              <div className="h-5 w-16 rounded-full bg-muted/40" />
            </div>
            <div className="h-7 w-full rounded-lg bg-muted/50" />
          </div>
        ))}
      </div>
    </div>
  );
}

const activityConfig = {
  applied: { icon: Briefcase, color: '#6366f1', label: 'Applied' },
  interview: { icon: Calendar, color: '#10b981', label: 'Interview' },
  saved: { icon: Bookmark, color: '#8b5cf6', label: 'Saved' },
  viewed: { icon: Eye, color: '#64748b', label: 'Viewed' },
  offer: { icon: Star, color: '#f59e0b', label: 'Offer' },
  rejected: { icon: XCircle, color: '#ef4444', label: 'Rejected' },
  updated_resume: { icon: FileText, color: '#8b5cf6', label: 'Resume Updated' },
  updated_profile: { icon: CheckCircle2, color: '#10b981', label: 'Profile Updated' },
  resume_parsed: { icon: FileCode, color: '#ec4899', label: 'Resume Parsed' },
  ai_request: { icon: Zap, color: '#3b82f6', label: 'AI Action' },
  subscription_changed: { icon: CreditCard, color: '#f59e0b', label: 'Plan Updated' },
};

function formatTime(dateStr?: string) {
  if (!dateStr) return 'Recently';
  const d = new Date(dateStr);
  const diffMs = Date.now() - d.getTime();
  const m = Math.floor(diffMs / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  return days === 1 ? 'Yesterday' : `${days}d ago`;
}

export default function DashboardPage() {
  const router = useRouter();
  const { isSignedIn, isLoaded, signOut } = useAuth();
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<{
    type: 'conflict' | 'suspended' | 'unverified' | 'generic';
    title: string;
    message: string;
    code?: string;
  } | null>(null);
  const [user, setUser] = useState<DbUser | null>(null);
  const [profile, setProfile] = useState<DbProfile | null>(null);
  const [stats, setStats] = useState<any>({ visitedCount: 0, skillsCount: 0, savedCount: 0, appliedCount: 0, todayJobVisits: 0 });
  const [activities, setActivities] = useState<any[]>([]);
  const [chartData, setChartData] = useState<any[]>([]);
  const [subscription, setSubscription] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    let hasCache = false;
    try {
      const raw = sessionStorage.getItem('gohyred_dashboard_data');
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached?.user) {
          hasCache = true;
          setUser(cached.user);
          if (cached.profile) setProfile(cached.profile);
          if (cached.usage) setUsage(cached.usage);
          if (cached.subscription) setSubscription(cached.subscription);
          if (cached.stats) setStats(cached.stats);
          if (cached.recentActivities) setActivities(cached.recentActivities);
          if (cached.chartData) setChartData(cached.chartData);
          setLoading(false);
        }
      }
    } catch { }

    async function loadData() {
      try {
        const dash = await fetchDashboardData();

        if (dash?.success && dash?.user) {
          setAuthError(null);
          setUser(dash.user);
          if (dash.profile?.isOnboarded === false) { router.push('/onboarding'); return; }
          setProfile(dash.profile);
          setUsage(dash.usage || null);
          // PERFORMANCE (audit rule 11): the global jobs figure is the STATIC
          // JOB_COVERAGE_LABEL — no live count is displayed or tracked here.
          setSubscription(dash.subscription || null);
          if (dash.stats) setStats(dash.stats);
          if (dash.recentActivities) setActivities(dash.recentActivities);
          if (dash.chartData) setChartData(dash.chartData);

          try {
            sessionStorage.setItem('gohyred_dashboard_data', JSON.stringify(dash));
            if (dash.subscription?.planId) {
              const isPro = dash.subscription.planId === 'pro_monthly' || dash.subscription.planId === 'pro_yearly';
              sessionStorage.setItem('gohyred_is_pro', String(isPro));
            }
          } catch { }
        } else if (dash?.code === 'IDENTITY_CONFLICT' || dash?.status === 409) {
          setAuthError({
            type: 'conflict',
            title: 'Account Identity Conflict',
            message: dash.error || 'An account with this email address already exists under another sign-in method or instance. To protect your account security, automatic merging is not permitted.',
            code: dash.code,
          });
        } else if (dash?.code === 'ACCOUNT_SUSPENDED' || dash?.status === 403) {
          setAuthError({
            type: 'suspended',
            title: 'Account Suspended',
            message: dash.error || 'This account has been suspended. Please contact support.',
            code: dash.code,
          });
        } else if (dash?.code === 'EMAIL_VERIFICATION_REQUIRED') {
          setAuthError({
            type: 'unverified',
            title: 'Email Verification Required',
            message: dash.error || 'Please verify your email address to access your dashboard.',
            code: dash.code,
          });
        } else if (!isSignedIn) {
          router.push('/sign-in');
        } else {
          // Authenticated Clerk session, but API returned an error: DO NOT redirect to /sign-in
          setAuthError({
            type: 'generic',
            title: 'Unable to Load Dashboard',
            message: dash?.error || 'A temporary server error occurred while retrieving your dashboard data. Please retry.',
            code: dash?.code || 'FETCH_FAILED',
          });
        }
      } catch (error) {
        console.error("Dashboard Load Error", error);
        if (!isSignedIn) {
          router.push('/sign-in');
        } else {
          setAuthError({
            type: 'generic',
            title: 'Unable to Load Dashboard',
            message: 'A temporary network or server error occurred. Please try again.',
          });
        }
      } finally {
        setLoading(false);
      }
    }

    loadData();

    // Revalidate stats on window focus/tab return for real-time accuracy
    const handleFocus = () => { loadData(); };
    window.addEventListener('focus', handleFocus);
    return () => { window.removeEventListener('focus', handleFocus); };
  }, [router, isLoaded, isSignedIn]);

  const firstName = user?.fullName?.split(' ')[0] || 'User';

  const incompleteTasks = [];
  if (!profile?.resumeUrl) incompleteTasks.push("Upload Resume");
  if (!profile?.skills || profile.skills.length === 0) incompleteTasks.push("Add Skills");
  if (!user?.profileImage) incompleteTasks.push("Upload Profile Photo");
  if (!profile?.phone) incompleteTasks.push("Add Phone Number");
  if (!profile?.location) incompleteTasks.push("Add Location");
  if (!profile?.linkedinUrl) incompleteTasks.push("Add LinkedIn Profile");
  if (!profile?.portfolioUrl) incompleteTasks.push("Add Portfolio Link");

  // ── Auth gate: Dashboard is a login-only experience ─────────────────────
  // Anonymous (and not-yet-loaded) visitors see the safe blurred shell +
  // centered login card. No private API calls run for them.
  if (!isLoaded) {
    return <DashboardLoadingSkeleton />;
  }

  if (!isSignedIn) {
    return (
      <AuthRequiredView
        title="Welcome to your personal dashboard"
        description="Sign in to see your saved jobs, application activity, daily usage, and tailored recommendations."
      >
        <div className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5">
          <DashboardBlurShell />
        </div>
      </AuthRequiredView>
    );
  }

  if (loading) {
    return <DashboardLoadingSkeleton />;
  }

  if (authError) {
    return (
      <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-2xl w-full mx-auto flex items-center justify-center min-h-[60vh]">
        <div className="w-full card-premium p-6 sm:p-8 rounded-2xl border border-destructive/30 bg-destructive/5 space-y-6 text-center">
          <div className="w-12 h-12 rounded-full bg-destructive/15 text-destructive flex items-center justify-center mx-auto">
            {authError.type === 'conflict' ? (
              <ShieldAlert className="w-6 h-6" />
            ) : (
              <AlertTriangle className="w-6 h-6" />
            )}
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-foreground">
              {authError.title}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
              {authError.message}
            </p>
            {authError.code && (
              <span className="inline-block text-[11px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground mt-2">
                Code: {authError.code}
              </span>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button
              variant="default"
              className="w-full sm:w-auto rounded-xl gap-2 font-medium"
              onClick={() => signOut({ redirectUrl: '/sign-in' })}
            >
              <LogOut className="w-4 h-4" />
              Sign Out & Switch Account
            </Button>
            <Button
              variant="outline"
              className="w-full sm:w-auto rounded-xl gap-2 border-border"
              onClick={() => {
                setLoading(true);
                setAuthError(null);
                void fetchDashboardData(true).then((data) => {
                  if (data?.success && data?.user) {
                    setUser(data.user);
                    setProfile(data.profile);
                    setUsage(data.usage || null);
                    setSubscription(data.subscription || null);
                    if (data.stats) setStats(data.stats);
                    if (data.recentActivities) setActivities(data.recentActivities);
                    if (data.chartData) setChartData(data.chartData);
                  } else if (data?.code === 'IDENTITY_CONFLICT' || data?.status === 409) {
                    setAuthError({
                      type: 'conflict',
                      title: 'Account Identity Conflict',
                      message: data.error || 'An account with this email address already exists.',
                      code: data.code,
                    });
                  } else {
                    setAuthError({
                      type: 'generic',
                      title: 'Unable to Load Dashboard',
                      message: data?.error || 'Failed to refresh dashboard data.',
                      code: data?.code,
                    });
                  }
                  setLoading(false);
                });
              }}
            >
              <RefreshCw className="w-4 h-4" />
              Retry
            </Button>
          </div>
          <div className="text-xs text-muted-foreground">
            Need assistance? <Link href="/contact" className="underline hover:text-foreground">Contact Support</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5"
    >

      {/* ── Welcome Header ── */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
      >
        <div>
          <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2 flex-wrap" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            {loading
              ? <><span>Welcome back,</span><Skeleton className="w-24 h-6 inline-block" /></>
              : <><span>Welcome back, {firstName}</span><PlanBadge planId={usage?.planId || subscription?.planId} size="sm" /></>
            }
          </h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            {loading ? '...' : (
              <span className="font-semibold text-foreground">{JOB_COVERAGE_LABEL}</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/jobs">
            <Button size="sm" variant="secondary" className="rounded-xl border border-border/60 font-medium">
              <Briefcase className="w-3.5 h-3.5 mr-1.5" />
              Browse Jobs
            </Button>
          </Link>
          <Link href="/resume">
            <Button size="sm" variant="outline" className="rounded-xl border-border hover:border-primary/30">
              Manage Resume
            </Button>
          </Link>
        </div>
      </motion.div>


      {/* ── Subscription Status Card ── */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="card-premium p-5"
        aria-label="Subscription and billing information"
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          {/* Plan info */}
          <div className="flex items-center gap-3 flex-1">
            <div className="w-10 h-10 rounded-xl bg-primary/8 flex items-center justify-center flex-shrink-0">
              <CreditCard className="w-5 h-5 text-primary" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold">{usage?.planName || subscription?.planName || 'Free Plan'}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {subscription?.status || 'Active'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {usage?.isPro
                  ? 'Pro plan — higher daily job access, unlimited searches, Match My Skills, Resume Analysis & ATS Score'
                  : 'Free plan — 50 jobs/day, 2 searches/day, 2 Match My Skills/day, 2 resume uploads/day'}
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-3 w-full sm:w-auto justify-end flex-shrink-0">
            {!usage?.isPro && !subscription?.features?.hasProAccess && (
              <Button
                id="dashboard-upgrade-btn"
                size="sm"
                onClick={() => router.push('/pricing')}
                className="rounded-xl gradient-brand text-white border-0 font-semibold text-[11px] px-4 hover:opacity-90 shadow-sm h-8"
                aria-label="Upgrade to Pro plan"
              >

                Upgrade to Pro
              </Button>
            )}
            <Link href="/settings/billing">
              <Button
                id="dashboard-manage-sub-btn"
                size="sm"
                variant="outline"
                className="rounded-xl text-[11px] px-4 h-8"
                aria-label="Manage subscription"
              >
                Manage Billing
              </Button>
            </Link>
          </div>
        </div>
      </motion.div>

      {/* ── Live Usage Section (plan-aware) ── */}
      {usage && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          aria-label="Your plan usage"
          className="space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold">{usage.isPro ? 'Your usage' : 'Your Free plan usage'}</h3>
            <span className="text-[11px] text-muted-foreground">Live from your account</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <UsageCard
              title="Jobs Accessed"
              periodLabel="Today"
              used={usage.daily?.jobs?.used ?? 0}
              limit={usage.daily?.jobs?.limit}
              remaining={usage.daily?.jobs?.remaining}
              resetLabel="Resets tomorrow"
              icon={<Briefcase className="w-4 h-4" />}
            />
            <UsageCard
              title="Job Searches"
              periodLabel="Today"
              used={usage.daily?.searches?.used ?? 0}
              limit={usage.daily?.searches?.limit}
              remaining={usage.daily?.searches?.remaining}
              resetLabel="Resets tomorrow"
              icon={<TrendingUp className="w-4 h-4" />}
            />
            <UsageCard
              title="Match My Skills"
              periodLabel="Today"
              used={usage.daily?.matchMySkills?.used ?? 0}
              limit={usage.daily?.matchMySkills?.limit}
              remaining={usage.daily?.matchMySkills?.remaining}
              resetLabel="Resets tomorrow"
              icon={<CreditCard className="w-4 h-4" />}
            />
            <UsageCard
              title="Resume Uploads"
              periodLabel="Today"
              used={usage.daily?.resumeUploads?.used ?? 0}
              limit={usage.daily?.resumeUploads?.limit}
              remaining={usage.daily?.resumeUploads?.remaining}
              resetLabel="Resets tomorrow"
              icon={<FileText className="w-4 h-4" />}
            />
          </div>

          {((usage.weekly?.resumeAnalysis?.limit ?? 0) > 0 || (usage.weekly?.atsScore?.limit ?? 0) > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <UsageCard
                title="Resume Analysis"
                periodLabel="This week"
                used={usage.weekly?.resumeAnalysis?.used ?? 0}
                limit={usage.weekly?.resumeAnalysis?.limit}
                remaining={usage.weekly?.resumeAnalysis?.remaining}
                resetLabel="Resets Monday"
                icon={<FileCode className="w-4 h-4" />}
              />
              <UsageCard
                title="ATS Score"
                periodLabel="This week"
                used={usage.weekly?.atsScore?.used ?? 0}
                limit={usage.weekly?.atsScore?.limit}
                remaining={usage.weekly?.atsScore?.remaining}
                resetLabel="Resets Monday"
                icon={<CheckCircle2 className="w-4 h-4" />}
              />
            </div>
          )}

          <UsageCard
            title="Saved Jobs"
            used={usage.savedJobs?.used ?? 0}
            limit={usage.savedJobs?.limit}
            remaining={usage.savedJobs?.remaining}
            resetLabel={usage.savedJobs?.unlimited ? undefined : 'Free up slots by unsaving'}
            icon={<Bookmark className="w-4 h-4" />}
            className={usage.savedJobs?.unlimited ? 'sm:col-span-2 lg:col-span-2' : undefined}
          />

          {/* Free upgrade section — natural SaaS upgrade, not an ad */}
          {!usage.isPro && (
            <UpgradeToProCard
              title="Unlock the full Gohyred experience"
              description="Upgrade to Pro and get higher daily job access, unlimited searches, unlimited Match My Skills, more resume uploads, Resume Analysis, ATS Score, and more powerful job discovery."
            />
          )}
        </motion.section>
      )}


      {!loading && !profile?.resumeUrl && (!profile?.skills || profile.skills.length === 0) && (
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          className="card-premium p-6 border-dashed border-2 border-primary/25 flex flex-col md:flex-row items-center justify-between gap-6"
        >
          <div className="space-y-2 text-center md:text-left">
            <div className="flex items-center gap-2 justify-center md:justify-start">
              <div className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
              <h3 className="font-bold">Complete your profile for better job recommendations</h3>
            </div>
            <p className="text-sm text-muted-foreground max-w-xl">
              Gohyred uses AI to match you with opportunities. Upload a resume or add skills to get started.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 justify-center w-full md:w-auto mt-2 md:mt-0">
            <Link href="/resume" className="flex-1 md:flex-none"><Button size="sm" className="w-full rounded-xl gradient-brand text-white border-0 shadow-sm">Upload Resume</Button></Link>
            <Link href="/resume" className="flex-1 md:flex-none"><Button size="sm" variant="outline" className="w-full rounded-xl">Add Skills</Button></Link>
          </div>
        </motion.div>
      )}

      {/* ── Stats Grid ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => <StatCardSkeleton key={i} />)
        ) : (
          <>
            <StatCard icon={Zap} label="Jobs Available" value={JOB_COVERAGE_LABEL} color="#f59e0b" href="/jobs" />
            <StatCard icon={Bookmark} label="Saved Jobs" value={stats.savedCount} color="#8b5cf6" href="/jobs/saved" />
            <StatCard icon={Eye} label="Visited Openings" value={stats.visitedCount} color="#6366f1" />
            <StatCard icon={Code2} label="Skills in Profile" value={stats.skillsCount} color="#10b981" href="/resume" />
          </>
        )}
      </div>

      {/* ── Activity Chart + Resume Intel ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Chart */}
        <div className="lg:col-span-2 card-premium p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-semibold text-sm">Job View Activity</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Unique openings visited this week</p>
            </div>
            <Badge variant="secondary" className="rounded-lg text-xs">Last 7 days</Badge>
          </div>
          {loading ? (
            <Skeleton className="w-full h-48 rounded-xl" />
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <AreaChart data={chartData}>
                <defs>
                  <linearGradient id="colorVisited" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="oklch(0.53 0.24 258)" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="oklch(0.53 0.24 258)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="day" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                <Tooltip
                  contentStyle={{ borderRadius: '12px', border: '1px solid var(--border)', fontSize: 12, background: 'var(--card)' }}
                />
                <Area type="monotone" dataKey="visited" stroke="oklch(0.53 0.24 258)" fill="url(#colorVisited)" strokeWidth={2.5} dot={false} name="Visited" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Resume Intel */}
        <div className="card-premium p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-sm">Resume Intelligence</h3>
            <Link href="/resume" className="text-xs text-primary hover:underline flex items-center gap-1 touch-auto">
              Manage <ChevronRight className="w-3 h-3" />
            </Link>
          </div>

          {loading ? (
            <div className="space-y-3 flex-1">
              <Skeleton className="h-4 w-full rounded" />
              <Skeleton className="h-12 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          ) : !profile?.resumeUrl ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-500">
                <Zap className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold mb-0.5">No Resume Uploaded</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed max-w-[200px]">Upload to detect your domain, extract skills, and get role suggestions.</p>
              </div>
              <Link href="/resume">
                <Button size="sm" className="rounded-xl gradient-brand border-0 text-white text-xs h-8">Upload Resume</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-3.5 flex-1">
              {profile.resumeCategory && (
                <div className="p-3 rounded-xl bg-primary/6 border border-primary/12">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-0.5 font-semibold">Detected Domain</p>
                  <p className="text-sm font-bold text-primary">{profile.resumeCategory}</p>
                </div>
              )}
              {profile.resumeSummary && (
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed px-1">
                  {profile.resumeSummary}
                </p>
              )}
              <div className="grid grid-cols-3 gap-2">
                <div className="p-3 rounded-xl bg-muted/50 text-center">
                  <div className="text-xl font-extrabold">{profile.skills?.length || 0}</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Skills</div>
                </div>
                <div className="p-3 rounded-xl bg-muted/50 text-center flex flex-col justify-center">
                  <div className="text-xs font-bold text-emerald-500">Active</div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Status</div>
                </div>
                <div className="p-3 rounded-xl bg-muted/50 text-center flex flex-col justify-center">
                  <div className="text-sm font-extrabold">
                    {profile.lastAnalyzedAt ? new Date(profile.lastAnalyzedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}
                  </div>
                  <div className="text-[10px] text-muted-foreground mt-0.5">Analyzed</div>
                </div>
              </div>
              {(profile.suggestedRoles?.length ?? 0) > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Suggested Roles</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(profile.suggestedRoles ?? []).slice(0, 3).map(role => (
                      <Badge key={role} variant="secondary" className="rounded-full text-[10px] px-2 py-0.5">{role}</Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Activity + Quick Links ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Activity */}
        <div className="card-premium p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-sm">Recent Activity</h3>
            <Link href="/applications" className="text-xs text-primary hover:underline flex items-center gap-1 touch-auto">
              View all <ChevronRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="space-y-3">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => <ActivitySkeleton key={i} />)
            ) : activities.length === 0 ? (
              <div className="text-center py-8">
                <div className="w-10 h-10 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-2 text-muted-foreground">
                  <Eye className="w-5 h-5" />
                </div>
                <p className="text-sm text-muted-foreground">No recent activity yet.</p>
                <p className="text-xs text-muted-foreground/70 mt-0.5">Start browsing jobs to see activity here.</p>
              </div>
            ) : (
              activities.slice(0, 5).map((act) => {
                const config = activityConfig[act.type as keyof typeof activityConfig] || { icon: Briefcase, color: '#6366f1', label: 'Activity' };
                const Icon = config.icon;
                const titleText = act.jobTitle || act.details || config.label;
                const subText = act.company || '';
                return (
                  <div key={act._id || act.id} className="flex items-center gap-3 group py-0.5">
                    <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-transform group-hover:scale-105 duration-200"
                      style={{ backgroundColor: `${config.color}14` }}>
                      <Icon className="w-4 h-4" style={{ color: config.color }} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{titleText}</p>
                      {subText && <p className="text-xs text-muted-foreground truncate">{subText}</p>}
                    </div>
                    <div className="text-right flex-shrink-0 space-y-0.5">
                      {act.type === 'applied' && <Badge variant="secondary" className="text-[10px] rounded-full block">Applied</Badge>}
                      {act.type === 'interview' && <Badge className="text-[10px] rounded-full block badge-emerald border">Interview</Badge>}
                      {act.type === 'offer' && <Badge className="text-[10px] rounde d-full block badge-amber border">Offer</Badge>}
                      <p className="text-[10px] text-muted-foreground">{formatTime(act.createdAt)}</p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Quick Links */}
        <div className="card-premium p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-sm">Quick Links</h3>
          </div>
          <div className="space-y-2">
            {[
              { href: '/jobs', icon: Briefcase, color: '#6366f1', label: 'Browse Jobs', sub: 'Search all available listings' },
              { href: '/jobs/saved', icon: Bookmark, color: '#f59e0b', label: 'Saved Jobs', sub: 'View your bookmarked roles' },
              { href: '/resume', icon: FileText, color: '#10b981', label: 'Manage Resume', sub: 'Upload or update your CV' },
              { href: '/profile', icon: User, color: '#ec4899', label: 'Edit Profile', sub: 'Update your skills & experience' },
              { href: '/settings', icon: Star, color: '#8b5cf6', label: 'Settings', sub: 'Appearance and preferences' },
            ].map(({ href, icon: Icon, color, label, sub }) => (
              <Link key={href} href={href}
                className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted/50 transition-colors group">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: `${color}14` }}>
                  <Icon className="w-4 h-4" style={{ color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium group-hover:text-primary transition-colors">{label}</p>
                  <p className="text-xs text-muted-foreground">{sub}</p>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/50 flex-shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      </div>


    </motion.div>
  );
}
