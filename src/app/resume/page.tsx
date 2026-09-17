'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Upload, FileText, Trash2,
  CheckCircle2, Clock, Plus, RefreshCw, AlertCircle,
  Lightbulb, Target, Code2,
  XCircle, Info, Brain, ArrowRight, BarChart3
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  fetchCurrentUser,
  fetchProfile,
  fetchUserPlanCurrent,
  updateProfile,
  uploadResume,
  parseResume,
  DbUser,
  DbProfile,
} from '@/lib/api-helper';
import { cn } from '@/lib/utils';
import { useAuth } from '@clerk/nextjs';
import { AuthRequiredView } from '@/components/auth-required-view';
import { UpgradeModal } from '@/components/pricing/UpgradeModal';
import { ProLimitReachedCard } from '@/components/plans/ProLimitReachedCard';
import Link from 'next/link';

interface AnalyzerStatusBrief {
  hasAccess: boolean;
  existingAnalysis: { overallScore: number; atsScore: number; updatedAt: string } | null;
}

// Safe, non-sensitive preview — used for the pre-auth loading state AND as
// the blurred placeholder shell behind the login gate for guests. Mirrors the
// real Resume manager layout with generic sample content only (no user data).
function ResumePageSkeleton() {
  const skills = ['React', 'TypeScript', 'Node.js', 'SQL', 'AWS', 'Python'];
  const improvements = ['Add a stronger summary', 'Highlight measurable outcomes', 'Tailor skills per role'];
  const bars = [
    { label: 'ATS Match', value: 82 },
    { label: 'Skills', value: 91 },
    { label: 'Formatting', value: 76 },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start animate-pulse">
      {/* Left Column */}
      <div className="lg:col-span-2 space-y-4">
        {/* AI Resume Analyzer Banner */}
        <div className="card-premium p-4 border-primary/20 bg-primary/5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center text-primary">
                <Brain className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <div className="text-sm font-bold">AI Resume Analyzer</div>
                <div className="h-2.5 w-48 rounded bg-muted/50" />
              </div>
            </div>
            <div className="h-9 w-32 rounded-xl bg-primary/25" />
          </div>
        </div>

        {/* Upload Dropzone */}
        <div className="card-premium border-2 border-dashed border-border/80 rounded-2xl p-6 text-center flex flex-col items-center justify-center min-h-[180px] space-y-2.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-sm font-semibold text-muted-foreground">Upload your resume</div>
          <div className="text-xs text-muted-foreground/70">PDF, DOCX or TXT — up to 5MB</div>
          <div className="h-8 w-32 rounded-xl bg-primary/15" />
        </div>

        {/* Skills Card */}
        <div className="card-premium p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold">Skills</div>
            <div className="h-7 w-16 rounded-lg bg-muted/60" />
          </div>
          <div className="flex flex-wrap gap-2">
            {skills.map((s) => (
              <span key={s} className="px-2.5 py-1 rounded-full bg-muted/50 text-xs text-muted-foreground">{s}</span>
            ))}
          </div>
        </div>

        {/* Experience Rows */}
        <div className="card-premium p-5 space-y-3.5">
          <div className="text-sm font-bold">Experience</div>
          {['Senior Engineer · Acme Corp', 'Engineer · Nimbus Inc', 'Intern · Vertex Labs'].map((x) => (
            <div key={x} className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-muted/50" />
              <div className="flex-1 space-y-1">
                <div className="text-[13px] font-medium text-muted-foreground">{x}</div>
                <div className="h-2 w-1/3 rounded bg-muted/40" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right Column */}
      <div className="space-y-4">
        {/* Score Card */}
        <div className="card-premium p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Target className="w-4 h-4 text-primary" /> Resume Score
          </div>
          <div className="flex items-center gap-3">
            <div className="w-16 h-16 rounded-full bg-primary/10 border-4 border-primary/25 flex items-center justify-center flex-shrink-0">
              <span className="text-lg font-extrabold text-primary/70">87</span>
            </div>
            <div className="space-y-1.5 flex-1">
              {bars.map((b) => (
                <div key={b.label}>
                  <div className="flex justify-between text-[10px] text-muted-foreground mb-0.5">
                    <span>{b.label}</span>
                    <span>{b.value}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted/40">
                    <div className="h-full rounded-full bg-primary/50" style={{ width: `${b.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Improvements */}
        <div className="card-premium p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Lightbulb className="w-4 h-4 text-primary" /> Improvements
          </div>
          {improvements.map((imp) => (
            <div key={imp} className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500/60 flex-shrink-0" />
              <span className="text-xs text-muted-foreground">{imp}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


export default function ResumePage() {
  const { isSignedIn, isLoaded } = useAuth();
  const [user, setUser]                   = useState<DbUser | null>(null);
  const [profile, setProfile]             = useState<DbProfile | null>(null);
  const [planId, setPlanId]               = useState<string>('free');
  const [loading, setLoading]             = useState(true);
  const [dragging, setDragging]           = useState(false);
  const [uploading, setUploading]         = useState(false);
  const [parsing, setParsing]             = useState(false);
  const [error, setError]                 = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [skillModalOpen, setSkillModalOpen] = useState(false);
  const [newSkillName, setNewSkillName]   = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [proLimitOpen, setProLimitOpen] = useState(false);
  const [proLimitInfo, setProLimitInfo] = useState<{ title?: string; description?: string; resetLabel?: string } | null>(null);
  const [analyzerStatus, setAnalyzerStatus] = useState<AnalyzerStatusBrief | null>(null);
  const [uploadUsage, setUploadUsage] = useState<{ used: number; limit: number; remaining: number; allowed: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Post-upload workflow states
  const [showWorkflowModal, setShowWorkflowModal] = useState(false);
  const [newlyExtractedSkills, setNewlyExtractedSkills] = useState<{ name: string; level: number }[]>([]);
  const [selectedWorkflow, setSelectedWorkflow] = useState<'merge' | 'replace'>('merge');
  const [tempProfileData, setTempProfileData] = useState<any>(null);


  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;

    try {
      const u = sessionStorage.getItem('gohyred_user');
      if (u) setUser(JSON.parse(u));
      const p = sessionStorage.getItem('gohyred_profile');
      if (p) {
        setProfile(JSON.parse(p));
        setLoading(false);
      }
      const cachedPlan = sessionStorage.getItem('gohyred_user_plan_id');
      if (cachedPlan) setPlanId(cachedPlan);
    } catch {}

    async function loadData() {
      try {
        // Fire ALL independent fetches in parallel instead of sequentially
        const [currentUser, planRes, profileData] = await Promise.all([
          fetchCurrentUser(),
          fetchUserPlanCurrent(),
          fetchProfile(),
          fetch('/api/resume-analyzer/status')
            .then(r => r.json())
            .then(d => { if (d.success) setAnalyzerStatus(d.data); })
            .catch(() => {}),
        ]);

        // Apply plan data immediately (doesn't depend on user)
        if (planRes?.subscription) {
          if (planRes.subscription.planId) {
            setPlanId(planRes.subscription.planId);
            try {
              sessionStorage.setItem('gohyred_user_plan_id', planRes.subscription.planId);
              const isProPlan = planRes.subscription.planId === 'pro_monthly' || planRes.subscription.planId === 'pro_yearly';
              sessionStorage.setItem('gohyred_is_pro', String(isProPlan));
            } catch {}
          }
          if (planRes.subscription.usage?.resumeUploads) {
            setUploadUsage(planRes.subscription.usage.resumeUploads);
          }
        }

        if (currentUser) {
          setUser(currentUser);
          try { sessionStorage.setItem('gohyred_user', JSON.stringify(currentUser)); } catch {}
        }
        if (profileData) {
          setProfile(profileData);
          try { sessionStorage.setItem('gohyred_profile', JSON.stringify(profileData)); } catch {}
        }

      } catch (err) {
        console.error("Error loading resume details:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [isLoaded, isSignedIn]);

  const [confirmReplaceModalOpen, setConfirmReplaceModalOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  const triggerLimitMessage = () => {
    const limitNum = uploadUsage?.limit || (planId === 'pro_yearly' ? 7 : (planId === 'pro_monthly' ? 5 : 2));
    const msg = planId === 'free'
      ? `You've reached your ${limitNum} resume uploads for this week. Your upload limit resets next week, or upgrade to Pro for a higher weekly allowance.`
      : `You've reached your ${limitNum} resume uploads for this week. Your upload limit resets next week.`;
    setError(msg);
    if (planId === 'free') {
      setUpgradeModalOpen(true);
    }
  };

  const processFile = async (file: File, confirmOverwrite = false) => {
    if (!user) return;
    setError(null);
    setSuccessMessage(null);

    if (uploadUsage && uploadUsage.remaining === 0) {
      triggerLimitMessage();
      return;
    }

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || (ext !== 'pdf' && ext !== 'docx')) {
      setError('Please upload a valid resume file. Supported formats: PDF, DOCX.');
      return;
    }

    // Single active resume replacement confirmation
    const hasExistingResume = Boolean(profile?.resumeUrl || profile?.resumeText);
    if (hasExistingResume && !confirmOverwrite) {
      setPendingFile(file);
      setConfirmReplaceModalOpen(true);
      return;
    }

    setUploading(true);
    try {
      const result = await uploadResume(user._id, file, confirmOverwrite);
      if (result.success) {
        setNewlyExtractedSkills(result.data.extractedSkills || []);
        setTempProfileData(result.data);
        setSelectedWorkflow('merge'); // default suggestion
        setShowWorkflowModal(true);
        fetchUserPlanCurrent(undefined, true).then(d => {
          if (d?.subscription) {
            if (d.subscription.planId) setPlanId(d.subscription.planId);
            if (d.subscription.usage?.resumeUploads) setUploadUsage(d.subscription.usage.resumeUploads);
          }
        }).catch(() => {});
      } else if (result.code === 'CONFIRM_REPLACE') {
        setPendingFile(file);
        setConfirmReplaceModalOpen(true);
      } else if (result.code === 'PRO_UPLOAD_LIMIT_REACHED' || (result.code && String(result.code).startsWith('PRO_'))) {
        // Pro user over the daily upload limit → professional reset card.
        setProLimitInfo({
          title: 'Daily limit reached',
          description: result.error || "You've reached today's resume upload limit.",
          resetLabel: 'Resets tomorrow',
        });
        setProLimitOpen(true);
      } else if (result.code === 'UPGRADE_TO_PRO' || result.code === 'RESUME_DAILY_LIMIT_REACHED' || result.code === 'AI_LIMIT_REACHED' || result.upgradeRequired) {
        setUpgradeModalOpen(true);
        setError(result.error || "You've reached today's free resume upload limit. Upgrade to Pro for more resume uploads every day.");
      } else {
        setError(result.error || 'Please upload a valid resume file.');
        fetchUserPlanCurrent(undefined, true).then(d => {
          if (d?.subscription) {
            if (d.subscription.planId) setPlanId(d.subscription.planId);
            if (d.subscription.usage?.resumeUploads) setUploadUsage(d.subscription.usage.resumeUploads);
          }
        }).catch(() => {});
      }
    } catch (err: any) {
      setError(err.message || 'Please upload a valid resume file.');
      fetchUserPlanCurrent(undefined, true).then(d => {
        if (d?.subscription) {
          if (d.subscription.planId) setPlanId(d.subscription.planId);
          if (d.subscription.usage?.resumeUploads) setUploadUsage(d.subscription.usage.resumeUploads);
        }
      }).catch(() => {});
    } finally {
      setUploading(false);
    }
  };

  const handleSelectWorkflow = async () => {
    if (!user || !tempProfileData) return;
    setShowWorkflowModal(false);
    setLoading(true);
    try {
      const preUploadSkills = profile?.skills || [];
      let finalSkills = [];
      if (selectedWorkflow === 'replace') {
        finalSkills = newlyExtractedSkills;
      } else {
        finalSkills = [...preUploadSkills];
        for (const s of newlyExtractedSkills) {
          if (!finalSkills.some(e => e.name.toLowerCase() === s.name.toLowerCase())) {
            finalSkills.push(s);
          }
        }
      }

      const updated = await updateProfile(user._id, { skills: finalSkills });
      if (updated) {
        // Now update profile to register resumeUrl, name, etc. from temp data
        const nextProfile = await fetchProfile(user._id, true);
        setProfile(nextProfile);
        setSuccessMessage(`Resume uploaded! We extracted and updated your skills list (${newlyExtractedSkills.length} skills detected).`);
      } else {
        setError('Failed to update profile skills.');
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred while finalizing resume.');
    } finally {
      setLoading(false);
      setTempProfileData(null);
    }
  };

  const handleFileChange  = async (e: React.ChangeEvent<HTMLInputElement>) => { if (e.target.files?.[0]) await processFile(e.target.files[0]); };
  const handleDragOver    = (e: React.DragEvent) => { e.preventDefault(); setDragging(true); };
  const handleDragLeave   = () => setDragging(false);
  const handleDrop        = async (e: React.DragEvent) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files?.[0]) await processFile(e.dataTransfer.files[0]); };

  const handleManualParse = async () => {
    if (!user || !profile?.resumeUrl || parsing) return;
    setParsing(true); setError(null); setSuccessMessage(null);
    try {
      const result = await parseResume(user._id);
      if (result.success) {
        setSuccessMessage(`Re-parsed! ${result.data.skillsExtractedCount} skills. Category: ${result.data.resumeCategory}`);
        setProfile(await fetchProfile(user._id, true));
      } else { 
        if (result.error?.includes('limit') || result.error?.includes('Pro') || result.error?.includes('Upgrade')) {
          setUpgradeModalOpen(true);
        } else {
          setError(result.error || 'Failed to parse resume.'); 
        }
      }
    } catch (err: any) { 
      const msg = err.message || '';
      if (msg.includes('limit') || msg.includes('Pro') || msg.includes('403') || msg.includes('Upgrade')) {
        setUpgradeModalOpen(true);
      } else {
        setError(msg || 'Parsing error.'); 
      }
    }
    finally { setParsing(false); }
  };

  const handleDeleteResume = async () => {
    if (!user || !profile) return;
    try {
      const updated = await updateProfile(user._id, {
        resumeUrl: '',
        resumeName: '',
        resumeUpdatedAt: null,
        skills: [],
        resumeText: '',
        resumeCategory: '',
        resumeSummary: '',
        suggestedRoles: [],
        lastAnalyzedAt: null,
        resumeInsights: {
          found: [],
          missing: [],
          tips: []
        },
        bio: '',
        experiences: [],
        education: [],
        projects: []
      });
      if (updated) { 
        setProfile(updated); 
        setAnalyzerStatus(null);
        setSuccessMessage('Resume removed.'); 
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem('gohyred_filter_query');
        }
      }
    } catch (err: any) { setError(err.message || 'Failed to remove resume.'); }
  };

  const handleAddSkill = async () => {
    if (!user || !profile || !newSkillName.trim()) return;
    if (profile.skills.some(s => s.name.toLowerCase() === newSkillName.trim().toLowerCase())) { setError('Skill already exists.'); return; }
    const updated = await updateProfile(user._id, { skills: [...profile.skills, { name: newSkillName.trim(), level: 100 }] });
    if (updated) { setProfile(updated); setNewSkillName(''); setSkillModalOpen(false); setSuccessMessage('Skill added.'); }
  };

  const handleRemoveSkill = async (skillName: string) => {
    if (!user || !profile) return;
    const updated = await updateProfile(user._id, { skills: profile.skills.filter(s => s.name !== skillName) });
    if (updated) { setProfile(updated); setSuccessMessage('Skill removed.'); }
  };

  const formatDate = (d?: string | Date | null) =>
    d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never';

  const insights = profile?.resumeInsights;

  // ── Auth gate: Resume manager is a login-only experience ──────────────
  if (!isLoaded) {
    return (
      <div className="flex-1 p-3 sm:p-4 lg:p-6 max-w-6xl mx-auto w-full space-y-6">
        <ResumePageSkeleton />
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <AuthRequiredView
        title="Sign in to manage your resume"
        description="Upload your resume, extract skills, and get AI-powered career insights — all saved safely to your account."
      >
        <div className="flex-1 p-3 sm:p-4 lg:p-6 max-w-6xl mx-auto w-full space-y-6">
          <ResumePageSkeleton />
        </div>
      </AuthRequiredView>
    );
  }

  return (
    <motion.main
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="flex-1 p-3 sm:p-4 lg:p-6 max-w-6xl mx-auto w-full space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold mb-1" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Resume Manager</h1>
          <p className="text-muted-foreground text-sm">Upload your resume to extract skills, detect your domain, and get career insights</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {profile?.resumeUrl && (
            <Button size="sm" variant="outline" onClick={handleManualParse} disabled={parsing}
              className="rounded-xl gap-1.5 text-xs border-border bg-card shadow-sm h-9 btn-press">
              <RefreshCw className={cn("w-3.5 h-3.5", parsing && "animate-spin")} />
              {parsing ? 'Analyzing...' : 'Re-analyze Resume'}
            </Button>
          )}
        </div>
      </div>

      {/* Alerts */}
      <AnimatePresence>
        {error && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="p-4 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-sm flex items-center gap-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" /><span>{error}</span>
          </motion.div>
        )}
        {successMessage && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-sm flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 flex-shrink-0" /><span>{successMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start animate-pulse">
          {/* Left Column Skeletons */}
          <div className="lg:col-span-2 space-y-6">
            {/* AI Resume Analyzer Banner Skeleton */}
            <div className="card-premium p-5 border-primary/20 bg-primary/5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/20" />
                  <div className="space-y-2">
                    <div className="h-4 w-36 bg-muted/60 rounded-lg" />
                    <div className="h-3 w-48 bg-muted/40 rounded-lg" />
                  </div>
                </div>
                <div className="h-9 w-32 bg-primary/20 rounded-xl hidden sm:block" />
              </div>
            </div>

            {/* Upload Dropzone Skeleton */}
            <div className="card-premium border-2 border-dashed border-border/80 rounded-2xl p-8 text-center flex flex-col items-center justify-center min-h-[210px] space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-muted/50" />
              <div className="h-4 w-44 bg-muted/60 rounded-lg" />
              <div className="h-3 w-64 bg-muted/40 rounded-lg" />
              <div className="h-8 w-32 bg-muted/50 rounded-xl mt-1" />
            </div>

            {/* Skills Card Skeleton */}
            <div className="card-premium p-6 space-y-4">
              <div className="flex justify-between items-center mb-2">
                <div className="space-y-1.5">
                  <div className="h-4 w-24 bg-muted/60 rounded-lg" />
                  <div className="h-3 w-56 bg-muted/40 rounded-lg" />
                </div>
                <div className="h-8 w-24 bg-muted/50 rounded-xl" />
              </div>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <div className="h-7 w-20 bg-muted/40 rounded-xl" />
                <div className="h-7 w-24 bg-muted/40 rounded-xl" />
                <div className="h-7 w-16 bg-muted/40 rounded-xl" />
                <div className="h-7 w-28 bg-muted/40 rounded-xl" />
                <div className="h-7 w-20 bg-muted/40 rounded-xl" />
                <div className="h-7 w-22 bg-muted/40 rounded-xl" />
              </div>
            </div>
          </div>

          {/* Right Column Skeletons */}
          <div className="space-y-6">
            <div className="card-premium p-5 space-y-4">
              <div className="h-4 w-36 bg-muted/60 rounded-lg" />
              <div className="h-20 bg-muted/30 rounded-xl" />
              <div className="space-y-2 pt-2">
                <div className="h-3 w-full bg-muted/40 rounded-lg" />
                <div className="h-3 w-4/5 bg-muted/40 rounded-lg" />
                <div className="h-3 w-2/3 bg-muted/40 rounded-lg" />
              </div>
            </div>

            <div className="card-premium p-5 space-y-4">
              <div className="h-4 w-28 bg-muted/60 rounded-lg" />
              <div className="h-10 bg-muted/30 rounded-xl" />
              <div className="h-10 bg-muted/30 rounded-xl" />
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

          {/* ── LEFT COL ─────────────────────────────────────── */}
          <div className="lg:col-span-2 space-y-6">

            {/* ── AI Resume Analyzer Banner ── */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/8 via-primary/5 to-transparent p-5"
            >
              <div className="absolute right-4 top-0 bottom-0 flex items-center opacity-10">
                <Brain className="w-24 h-24 text-primary" />
              </div>
              <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl gradient-brand flex items-center justify-center flex-shrink-0 shadow-md">
                    
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <h3 className="text-sm font-bold">AI Resume Analyzer</h3>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full gradient-brand text-white font-bold">PRO</span>
                    </div>
                    {analyzerStatus?.hasAccess && analyzerStatus?.existingAnalysis ? (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <BarChart3 className="w-3 h-3 text-primary" />
                          <span className="text-xs font-bold text-primary">{analyzerStatus.existingAnalysis.overallScore}%</span>
                          <span className="text-xs text-muted-foreground">overall</span>
                        </div>
                        <div className="w-px h-3 bg-border" />
                        <div className="flex items-center gap-1.5">
                          <Target className="w-3 h-3 text-emerald-500" />
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{analyzerStatus.existingAnalysis.atsScore}%</span>
                          <span className="text-xs text-muted-foreground">ATS</span>
                        </div>
                      </div>
                    ) : analyzerStatus?.hasAccess ? (
                      <p className="text-xs text-muted-foreground">Get ATS score, keyword analysis, skill gaps & more</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">Get your ATS score, detailed insights and complete professional report with Gohyred Pro</p>
                    )}
                  </div>
                </div>
                {analyzerStatus?.hasAccess ? (
                  <Button asChild size="sm" className="rounded-xl gradient-brand text-white border-0 shadow-md gap-1.5 flex-shrink-0 touch-auto">
                    <Link href="/resume/analyzer">
                      {analyzerStatus?.existingAnalysis ? (
                        <><BarChart3 className="w-3.5 h-3.5" />View Full Report</>
                      ) : (
                        <><Brain className="w-3.5 h-3.5" />Analyze Resume<ArrowRight className="w-3 h-3" /></>
                      )}
                    </Link>
                  </Button>
                ) : (
                  <Button asChild size="sm" className="rounded-xl gradient-brand text-white border-0 shadow-md gap-1.5 flex-shrink-0 touch-auto">
                    <Link href="/pricing">
                      Unlock Full Report
                    </Link>
                  </Button>
                )}
              </div>
            </motion.div>

            {/* Upload Zone */}
            <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".pdf,.docx" className="hidden" />
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
              onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={(e) => {
                if (uploadUsage && uploadUsage.remaining === 0) {
                  e.preventDefault();
                  setDragging(false);
                  triggerLimitMessage();
                  return;
                }
                handleDrop(e);
              }}
              onClick={() => {
                if (uploadUsage && uploadUsage.remaining === 0) {
                  triggerLimitMessage();
                  return;
                }
                fileInputRef.current?.click();
              }}
              className={cn(
                'border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center min-h-[210px]',
                dragging ? 'border-primary bg-primary/5' : (
                  uploadUsage && uploadUsage.remaining === 0
                    ? 'border-amber-500/30 dark:border-amber-500/40 bg-amber-500/5'
                    : 'border-border hover:border-primary/50 hover:bg-accent/50'
                ),
                (uploading || parsing) && 'opacity-65 pointer-events-none'
              )}>
              <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mb-3">
                {uploading || parsing ? (
                  <RefreshCw className="w-6 h-6 text-primary animate-spin" />
                ) : uploadUsage && uploadUsage.remaining === 0 ? (
                  <AlertCircle className="w-6 h-6 text-amber-500" />
                ) : (
                  <Upload className="w-6 h-6 text-primary" />
                )}
              </div>

              {/* Remaining Upload Allowance Indicator */}
              {uploadUsage && !uploading && !parsing && (
                <div className="mb-3">
                  {uploadUsage.remaining > 0 ? (
                    <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 gap-1.5 px-3 py-1 font-medium text-xs rounded-full">
                      
                      {uploadUsage.remaining} of {uploadUsage.limit} resume uploads remaining this week
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20 gap-1.5 px-3 py-1 font-medium text-xs rounded-full">
                      <AlertCircle className="w-3.5 h-3.5" />
                      0 of {uploadUsage.limit} resume uploads remaining this week
                    </Badge>
                  )}
                </div>
              )}

              {uploading ? (
                <><p className="font-semibold text-sm mb-1">Uploading &amp; analyzing resume...</p><p className="text-xs text-muted-foreground">Extracting skills, detecting domain, generating insights</p></>
              ) : parsing ? (
                <><p className="font-semibold text-sm mb-1">Re-analyzing resume...</p><p className="text-xs text-muted-foreground">Running intelligence engine</p></>
              ) : uploadUsage && uploadUsage.remaining === 0 ? (
                <>
                  <p className="font-semibold text-sm mb-1 text-amber-600 dark:text-amber-400">Weekly upload limit reached</p>
                  <p className="text-xs text-muted-foreground mb-4 max-w-md">
                    {planId === 'free'
                      ? 'You have used your 2 free uploads for this week. Your limit resets next week, or upgrade to Pro for a higher allowance.'
                      : `You have used your ${uploadUsage.limit} uploads for this week. Your limit resets next week.`}
                  </p>
                  {planId === 'free' ? (
                    <Button size="sm" type="button" onClick={(e) => { e.stopPropagation(); setUpgradeModalOpen(true); }} className="rounded-xl gradient-brand text-white border-0 hover:opacity-90 text-xs shadow-md glow-sm btn-press">
                      Upgrade to Pro
                    </Button>
                  ) : (
                    <Button size="sm" type="button" variant="outline" className="rounded-xl text-xs border-amber-500/30 text-amber-600 dark:text-amber-400">
                      Limit Reached (Resets Next Week)
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <p className="font-semibold text-sm mb-1">{profile?.resumeUrl ? 'Drop a new resume here to replace' : 'Drop your resume here'}</p>
                  <p className="text-xs text-muted-foreground mb-4">PDF or DOCX · Works for any career — Tech, Finance, HR, Marketing &amp; more</p>
                  <Button size="sm" type="button" className="rounded-xl gradient-brand text-white border-0 hover:opacity-90 text-xs shadow-md glow-sm btn-press">
                    <Plus className="w-3.5 h-3.5 mr-1.5" />{profile?.resumeUrl ? 'Replace Resume' : 'Upload Resume'}
                  </Button>
                </>
              )}
            </motion.div>

            {/* Current Resume Card */}
            {profile?.resumeUrl && (
              <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }}
                className="card-premium p-5 flex flex-col justify-center gap-4 relative min-h-[90px]">
                
                {/* Absolute Top-Right Corner Button */}
                <div className="absolute top-4 right-4 z-10">
                  <Button size="sm" variant="ghost" onClick={() => setDeleteModalOpen(true)}
                    className="rounded-lg h-8 px-2.5 text-xs text-destructive hover:bg-destructive/10 gap-1 touch-auto">
                    <Trash2 className="w-3.5 h-3.5" />Remove
                  </Button>
                </div>

                <div className="flex items-start gap-3 min-w-0 pr-24">
                  <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <FileText className="w-5 h-5 text-red-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{profile.resumeName || 'Uploaded Resume'}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                      <Clock className="w-3 h-3" /> Uploaded: {formatDate(profile.resumeUpdatedAt)}
                    </p>
                    {profile.resumeCategory && (
                      <Badge variant="secondary" className="mt-2 text-[10px] rounded-full font-bold bg-muted text-muted-foreground border-border/80 border">
                        {profile.resumeCategory}
                      </Badge>
                    )}
                  </div>
                </div>
              </motion.div>
            )}

            {/* Skills */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="card-premium p-6">
              <div className="flex justify-between items-center mb-5">
                <div>
                  <h3 className="font-semibold text-sm">Skills</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Auto-extracted from your resume + manually added</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setSkillModalOpen(true)} className="rounded-xl gap-1 h-8 text-xs touch-auto">
                  <Plus className="w-3.5 h-3.5" />Add Skill
                </Button>
              </div>
              {!profile?.skills || profile.skills.length === 0 ? (
                <div className="text-center py-10 space-y-2">
                  <Code2 className="w-8 h-8 mx-auto text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">No skills yet. Upload your resume to extract skills automatically.</p>
                  <p className="text-xs text-muted-foreground">Works for any career — software, design, finance, HR, marketing &amp; more.</p>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {profile.skills.map((skill) => (
                    <div key={skill.name}
                      className="flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-xl bg-muted/50 border border-border/80 text-xs hover:border-primary/30 transition-all group">
                      <span className="font-semibold">{skill.name}</span>
                      <button onClick={() => handleRemoveSkill(skill.name)}
                        className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-destructive transition-colors ml-1 touch-auto">
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </div>

          {/* ── RIGHT COL ─────────────────────────────────────── */}
          <div className="space-y-6">

            {/* Resume Intelligence Summary */}
            {profile?.resumeUrl ? (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="card-premium p-5 space-y-4">
                <h3 className="font-semibold text-sm">Resume Intelligence</h3>

                {/* Category */}
                {profile.resumeCategory && (
                  <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/15">
                    <p className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider mb-1">Detected Category</p>
                    <p className="text-sm font-bold text-primary">{profile.resumeCategory}</p>
                  </div>
                )}

                {/* Summary */}
                {profile.resumeSummary && (
                  <div className="space-y-1.5">
                    <p className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider">Auto Summary</p>
                    <p className="text-xs text-foreground leading-relaxed font-medium">{profile.resumeSummary}</p>
                  </div>
                )}

                {/* Suggested Roles */}
                {profile.suggestedRoles && profile.suggestedRoles.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[9px] text-muted-foreground uppercase font-bold tracking-wider flex items-center gap-1">
                      <Target className="w-3 h-3" /> Suggested Roles
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {profile.suggestedRoles.map(role => (
                        <Badge key={role} variant="secondary" className="rounded-full text-[10px] font-bold px-2.5 py-0.5 bg-muted text-muted-foreground border border-border/80">{role}</Badge>
                      ))}
                    </div>
                  </div>
                )}

                {/* Stats */}
                <div className="grid grid-cols-2 gap-2.5 text-[11px] font-semibold">
                  <div className="p-3 rounded-xl bg-muted/40 text-center">
                    <div className="text-lg font-extrabold text-foreground">{profile.skills?.length || 0}</div>
                    <div className="text-muted-foreground mt-0.5">Skills Found</div>
                  </div>
                  <div className="p-3 rounded-xl bg-muted/40 text-center">
                    <div className="text-lg font-extrabold text-foreground">
                      {profile.lastAnalyzedAt ? new Date(profile.lastAnalyzedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—'}
                    </div>
                    <div className="text-muted-foreground mt-0.5">Last Analyzed</div>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="card-premium p-5">
                <h3 className="font-semibold text-sm mb-3">Resume Intelligence</h3>
                <div className="text-center py-6 space-y-2.5">
                  <Lightbulb className="w-8 h-8 mx-auto text-amber-500/60" />
                  <p className="text-xs text-muted-foreground leading-relaxed px-4">Upload your resume to get domain detection, career role suggestions, and an auto-generated summary.</p>
                </div>
              </motion.div>
            )}

            {/* Resume Insights */}
            {profile?.resumeUrl && insights && (
              <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }} className="card-premium p-5 space-y-4">
                <h3 className="font-semibold text-sm">Resume Insights</h3>

                {insights.found.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">✓ What We Found</p>
                    {insights.found.map((item, i) => (
                      <div key={i} className="flex gap-2 text-xs">
                        <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-emerald-500" />
                        <span className="text-muted-foreground font-medium leading-relaxed">{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {insights.missing.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">⚠ Missing Sections</p>
                    {insights.missing.map((item, i) => (
                      <div key={i} className="flex gap-2 text-xs">
                        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-500" />
                        <span className="text-muted-foreground font-medium leading-relaxed">{item}</span>
                      </div>
                    ))}
                  </div>
                )}

                {insights.tips.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[9px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-blue-500" /> Tips to Improve
                    </p>
                    {insights.tips.map((tip, i) => (
                      <div key={i} className="flex gap-2 text-xs">
                        <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-blue-500" />
                        <span className="text-muted-foreground leading-relaxed font-medium">{tip}</span>
                      </div>
                    ))}
                  </div>
                )}

                {insights.found.length === 0 && insights.missing.length === 0 && insights.tips.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">Re-analyze your resume to generate fresh insights.</p>
                )}
              </motion.div>
            )}
          </div>
        </div>
      )}

      {/* Add Skill Dialog */}
      <Dialog open={skillModalOpen} onOpenChange={setSkillModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader><DialogTitle className="text-lg font-bold">Add Skill Manually</DialogTitle></DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-2">
              <Label htmlFor="skillName" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Skill Name</Label>
              <Input id="skillName" value={newSkillName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewSkillName(e.target.value)}
                placeholder="e.g. Tally, Figma, SEO, Recruitment, Python..."
                className="rounded-xl"
                dropdownDirection="up" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setSkillModalOpen(false)} className="rounded-xl">Cancel</Button>
            <Button onClick={handleAddSkill} className="rounded-xl gradient-brand text-white border-0 shadow-md btn-press">Add Skill</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Resume Confirmation Dialog */}
      <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <DialogContent className="max-w-md rounded-2xl border-destructive/20">
          <DialogHeader className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mb-3 text-destructive">
              <Trash2 className="w-6 h-6 animate-pulse" />
            </div>
            <DialogTitle className="text-lg font-bold text-foreground">Remove Resume?</DialogTitle>
            <p className="text-sm text-muted-foreground mt-2 px-2">
              Are you sure you want to remove your resume? This will also clear all auto-extracted skills and resume insights. This action cannot be undone.
            </p>
          </DialogHeader>
          <div className="flex w-full justify-center gap-12 mt-6">
            <Button onClick={async () => { setDeleteModalOpen(false); await handleDeleteResume(); }} className="rounded-xl bg-destructive hover:bg-destructive/90 text-white border-0 w-[120px] btn-press">
              Yes, Delete
            </Button>
            <Button variant="outline" onClick={() => setDeleteModalOpen(false)} className="rounded-xl w-[120px]">
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Newly Uploaded Skills Workflow Dialog */}
      <Dialog open={showWorkflowModal} onOpenChange={setShowWorkflowModal}>
        <DialogContent className="max-w-md rounded-2xl p-6 bg-card border border-border">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-center" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              We found {newlyExtractedSkills.length} new skill{newlyExtractedSkills.length === 1 ? '' : 's'}
            </DialogTitle>
            <p className="text-xs text-muted-foreground text-center mt-1">
              Gohyred parsed your resume. What would you like to do?
            </p>
          </DialogHeader>
          
          <div className="space-y-3 py-4">
            <div 
              onClick={() => setSelectedWorkflow('replace')}
              className={cn(
                "p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3",
                selectedWorkflow === 'replace'
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/20 hover:bg-accent/40"
              )}
            >
              <div className="w-4 h-4 rounded-full border border-primary flex items-center justify-center flex-shrink-0 mt-0.5">
                {selectedWorkflow === 'replace' && (
                  <div className="w-2.5 h-2.5 rounded-full bg-primary" />
                )}
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">Replace my existing skills</p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Remove old skills and use only resume skills.
                </p>
              </div>
            </div>

            <div 
              onClick={() => setSelectedWorkflow('merge')}
              className={cn(
                "p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start gap-3",
                selectedWorkflow === 'merge'
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/20 hover:bg-accent/40"
              )}
            >
              <div className="w-4 h-4 rounded-full border border-primary flex items-center justify-center flex-shrink-0 mt-0.5">
                {selectedWorkflow === 'merge' && (
                  <div className="w-2.5 h-2.5 rounded-full bg-primary" />
                )}
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">Add only new skills</p>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  Keep current skills and add only newly detected ones.
                </p>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button 
              onClick={handleSelectWorkflow}
              className="w-full rounded-xl gradient-brand text-white border-0 font-bold shadow-md glow-sm btn-press h-10"
            >
              Continue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Replace Active Resume Dialog */}
      <Dialog open={confirmReplaceModalOpen} onOpenChange={setConfirmReplaceModalOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-full bg-amber-500/10 flex items-center justify-center mb-3 text-amber-500">
              <AlertCircle className="w-6 h-6" />
            </div>
            <DialogTitle className="text-lg font-bold text-foreground">Replace Active Resume?</DialogTitle>
            <p className="text-sm text-muted-foreground mt-2 px-2">
              You already have an active resume uploaded. Uploading a new resume will replace your existing resume. Do you want to continue?
            </p>
          </DialogHeader>
          <DialogFooter className="sm:justify-center gap-3 mt-4">
            <Button variant="outline" onClick={() => { setConfirmReplaceModalOpen(false); setPendingFile(null); }} className="rounded-xl flex-1 max-w-[120px]">
              Cancel
            </Button>
            <Button
              onClick={async () => {
                setConfirmReplaceModalOpen(false);
                if (pendingFile) {
                  const target = pendingFile;
                  setPendingFile(null);
                  await processFile(target, true);
                }
              }}
              className="rounded-xl gradient-brand text-white border-0 flex-1 max-w-[150px] btn-press font-semibold"
            >
              Replace Resume
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <UpgradeModal 
        open={upgradeModalOpen} 
        onClose={() => setUpgradeModalOpen(false)} 
        featureName="AI Resume Builder" 
      />

      {/* Pro user upload limit reached → professional reset card */}
      <AnimatePresence>
        {proLimitOpen && proLimitInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setProLimitOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="w-full max-w-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <ProLimitReachedCard
                title={proLimitInfo.title}
                description={proLimitInfo.description}
                resetLabel={proLimitInfo.resetLabel}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.main>
  );
}
