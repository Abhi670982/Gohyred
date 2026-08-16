'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  Briefcase, MapPin, Upload, Plus, X,
  ChevronRight, ChevronLeft, Loader2, CheckCircle2, AlertCircle, Rocket
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { AutocompleteInput } from '@/components/ui/autocomplete';
import { fetchLocationSuggestions } from '@/lib/location-service';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useUser } from '@clerk/nextjs';
import { fetchCurrentUser, fetchProfile, updateProfile, DbUser, DbProfile } from '@/lib/api-helper';
import { trackGAEvent } from '@/lib/analytics';
import { EXPERIENCE_OPTIONS } from '@/lib/constants/experience';

export default function OnboardingPage() {
  const router = useRouter();
  const { user: clerkUser } = useUser();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Loading states
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [user, setUser] = useState<DbUser | null>(null);
  const [, setProfile] = useState<DbProfile | null>(null);

  // Wizard state (2 steps total)
  const [step, setStep] = useState(1);
  const totalSteps = 2;

  // Form Fields
  // Step 1: Professional Info & Location
  const [headline, setHeadline] = useState('');
  const [headlineValid, setHeadlineValid] = useState(false);
  const [headlineError, setHeadlineError] = useState<string | null>(null);
  const [experienceLevel, setExperienceLevel] = useState('entry');
  const [location, setLocation] = useState('');
  const [locationValid, setLocationValid] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  // Step 2: Resume & Skills
  const [resumeName, setResumeName] = useState('');
  const [resumeUrl, setResumeUrl] = useState('');
  const [skills, setSkills] = useState<{ name: string; level: number }[]>([]);
  const [newSkill, setNewSkill] = useState('');
  const [newSkillValid, setNewSkillValid] = useState(false);
  const [newSkillError, setNewSkillError] = useState<string | null>(null);

  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    async function loadData() {
      try {
        const currentUser = await fetchCurrentUser();
        if (currentUser) {
          setUser(currentUser);
          const prof = await fetchProfile(currentUser._id);
          setProfile(prof);
          
          // If already onboarded, redirect to resume page
          if (prof && prof.isOnboarded) {
            router.push('/resume');
            return;
          }
          
          // Prepopulate details if available
          if (prof) {
            if (prof.headline) {
              setHeadline(prof.headline);
              setHeadlineValid(true);
            }
            if (prof.experience) {
              setExperienceLevel(prof.experience);
            }
            if (prof.location) {
              setLocation(prof.location);
              setLocationValid(true);
            }
            if (prof.skills) setSkills(prof.skills);
            if (prof.resumeName) {
              setResumeName(prof.resumeName);
              setResumeUrl(prof.resumeUrl || '');
            }
          }
        } else {
          router.push('/sign-in');
        }
      } catch (err) {
        console.error("Error loading onboarding details:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [router]);

  const handleSkip = async () => {
    if (!user) return;
    setSubmitting(true);
    try {
      const updated = await updateProfile(user._id, {
        isOnboarded: true
      } as any);
      if (updated) {
        router.push('/resume');
      } else {
        setErrorMsg("Failed to update onboarding state. Please try again.");
        setSubmitting(false);
      }
    } catch (err) {
      console.error("Error skipping onboarding:", err);
      setErrorMsg("Failed to update onboarding state. Please try again.");
      setSubmitting(false);
    }
  };

  const handleNextStep = (e?: React.MouseEvent) => {
    e?.preventDefault();
    if (step === 1) {
      let hasError = false;

      // If user typed text into headline, it MUST be selected from suggestions
      if (headline.trim().length > 0 && !headlineValid) {
        setHeadlineError("Please select an option from the suggestions.");
        hasError = true;
      } else {
        setHeadlineError(null);
      }

      // If user typed text into location, it MUST be selected from suggestions
      if (location.trim().length > 0 && !locationValid) {
        setLocationError("Please select an option from the suggestions.");
        hasError = true;
      } else {
        setLocationError(null);
      }

      if (hasError) return;

      setStep(2);
    }
  };

  const handlePrevStep = (e?: React.MouseEvent) => {
    e?.preventDefault();
    setErrorMsg('');
    if (step > 1) {
      setStep(prev => prev - 1);
    }
  };

  const handleSelectSkill = (skillName: string) => {
    const trimmed = skillName.trim();
    if (!trimmed) return;
    const exists = skills.some(s => s.name.toLowerCase() === trimmed.toLowerCase());
    if (!exists) {
      setSkills(prev => [...prev, { name: trimmed, level: 80 }]);
    }
    setNewSkill('');
    setNewSkillValid(false);
    setNewSkillError(null);
  };

  const handleAddSkill = () => {
    if (!newSkill.trim()) return;
    if (!newSkillValid) {
      setNewSkillError("Please select a skill from the suggestions.");
      return;
    }
    handleSelectSkill(newSkill);
  };

  const handleRemoveSkill = (skillName: string) => {
    setSkills(prev => prev.filter(s => s.name !== skillName));
  };

  const handleResumeUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleResumeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension !== 'pdf' && extension !== 'docx') {
      setErrorMsg("Only PDF and DOCX files are allowed");
      return;
    }

    setUploading(true);
    setErrorMsg('');
    const formData = new FormData();
    formData.append('file', file);
    formData.append('userId', user._id);

    try {
      const res = await fetch('/api/upload-resume', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (data.success && data.data) {
        trackGAEvent('resume_upload', { file_type: file.type, file_size: file.size });
        setResumeName(data.data.resumeName);
        setResumeUrl(data.data.resumeUrl);
        if (data.data.skills) {
          setSkills(data.data.skills);
        }
      } else {
        setErrorMsg(data.error || "Failed to process resume");
      }
    } catch (err) {
      console.error(err);
      setErrorMsg("Network error during resume upload");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || submitting || showSuccessModal) return;

    if (step < totalSteps) {
      handleNextStep();
      return;
    }

    let hasStep1Error = false;

    if (headline.trim().length > 0 && !headlineValid) {
      setHeadlineError("Please select an option from the suggestions.");
      hasStep1Error = true;
    }

    if (location.trim().length > 0 && !locationValid) {
      setLocationError("Please select an option from the suggestions.");
      hasStep1Error = true;
    }

    if (hasStep1Error) {
      setStep(1);
      return;
    }

    // Process skills:
    // Only include valid selected skills.
    // Any manually typed text in newSkill that was NOT selected from suggestions is IGNORED and NOT saved.
    let finalSkills = [...skills];
    if (newSkill.trim().length > 0) {
      if (newSkillValid) {
        const trimmed = newSkill.trim();
        if (!finalSkills.some(s => s.name.toLowerCase() === trimmed.toLowerCase())) {
          finalSkills.push({ name: trimmed, level: 80 });
        }
      }
      // Reset newSkill state
      setNewSkill('');
      setNewSkillValid(false);
      setNewSkillError(null);
    }

    setSubmitting(true);
    setErrorMsg('');

    const payload = {
      headline,
      location,
      skills: finalSkills,
      resumeUrl,
      resumeName,
      experience: experienceLevel,
      isOnboarded: true
    };

    try {
      const updated = await updateProfile(user._id, payload as any);
      if (updated) {
        trackGAEvent('onboarding_complete');
        setShowSuccessModal(true);
        setTimeout(() => {
          router.push('/resume');
        }, 2000);
      } else {
        setErrorMsg("Failed to save your onboarding details.");
        setSubmitting(false);
      }
    } catch (err) {
      console.error("Onboarding submission error:", err);
      setErrorMsg("Something went wrong. Please check your inputs.");
      setSubmitting(false);
    }
  };

  const getGreetingName = () => {
    if (user?.fullName) return user.fullName.split(' ')[0];
    if (clerkUser?.firstName) return clerkUser.firstName;
    return 'there';
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-primary animate-spin mb-3" />
        <p className="text-xs text-muted-foreground animate-pulse">Loading onboarding session...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between p-4 sm:p-6 md:p-8">
      {/* Top Navbar Header */}
      <div className="max-w-xl w-full mx-auto flex justify-between items-center mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl gradient-brand flex items-center justify-center text-white font-bold text-base shadow-sm">
            J
          </div>
          <span className="font-extrabold text-lg tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Job<span className="text-foreground">Fusion</span>
          </span>
        </div>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={handleSkip}
          disabled={submitting}
          className="rounded-xl text-muted-foreground hover:text-foreground text-xs"
        >
          Skip Onboarding
        </Button>
      </div>

      {/* Main Wizard Card */}
      <div className="max-w-xl w-full mx-auto flex-1 flex flex-col justify-center">
        <motion.div 
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          className="card-premium p-6 sm:p-8 relative overflow-hidden"
        >
          {/* Progress bar */}
          <div className="absolute top-0 left-0 right-0 h-1 bg-muted">
            <motion.div 
              className="h-full gradient-brand"
              animate={{ width: `${(step / totalSteps) * 100}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>

          <div className="mb-6 flex justify-between items-center text-xs text-muted-foreground mt-2">
            <span>STEP {step} OF {totalSteps}</span>
            <span className="font-medium text-primary">
              {step === 1 && 'Professional Info & Location'}
              {step === 2 && 'Resume & Skills'}
            </span>
          </div>

          {errorMsg && (
            <div className="mb-5 p-3 rounded-xl bg-destructive/10 border border-destructive/25 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form 
            onSubmit={handleSubmit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const target = e.target as HTMLElement;

                // Focus check: determine if Enter originated inside the Skills input
                const isSkillsInput = target && (target.id === 'newSkill' || target.getAttribute('name') === 'newSkill' || target.closest('#newSkill') !== null);

                if (isSkillsInput) {
                  e.preventDefault();
                  e.stopPropagation();

                  // ENTER INSIDE SKILLS INPUT: NEVER COMPLETE ONBOARDING!
                  if (newSkill.trim().length > 0) {
                    if (!newSkillValid) {
                      setNewSkillError("Please select a skill from the suggestions.");
                    } else {
                      handleSelectSkill(newSkill);
                    }
                  }
                  return;
                }

                // Enter on Step 1 inputs:
                if (step === 1 && target && target.tagName === 'INPUT') {
                  e.preventDefault();
                  handleNextStep();
                  return;
                }

                // Enter OUTSIDE Skills input on Step 2:
                if (step === 2) {
                  e.preventDefault();
                  if (newSkill.trim().length > 0 && !newSkillValid) {
                    setNewSkill('');
                    setNewSkillError(null);
                  }
                  handleSubmit();
                }
              }
            }}
            className="space-y-6"
          >
            <AnimatePresence mode="wait">
              {/* Step 1: Professional Info & Location */}
              {step === 1 && (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-5"
                >
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Welcome, {getGreetingName()}!
                    </h2>
                    <p className="text-muted-foreground text-sm leading-relaxed">
                      Let's set up your professional profile to tailor job matches. What role and location are you looking for?
                    </p>
                  </div>

                  <div className="space-y-4 pt-2">
                    <div className="space-y-2">
                      <Label htmlFor="headline">Desired Job Title / Role</Label>
                      <div className="relative">
                        <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10 pointer-events-none" />
                        <AutocompleteInput
                          id="headline"
                          value={headline}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setHeadline(e.target.value);
                            setHeadlineValid(false);
                            if (headlineError) setHeadlineError(null);
                          }}
                          onSelect={(val) => {
                            setHeadline(val);
                            setHeadlineValid(true);
                            setHeadlineError(null);
                          }}
                          dataSource="roles"
                          placeholder="e.g. Frontend Engineer, Product Manager"
                          className={cn("pl-10 rounded-xl h-11", headlineError && "border-red-500 focus-visible:ring-red-500")}
                        />
                      </div>
                      {headlineError && (
                        <p className="text-xs text-red-500 font-medium mt-1 animate-in fade-in duration-150">
                          {headlineError}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="experienceLevel">Experience Level</Label>
                      <Select value={experienceLevel} onValueChange={setExperienceLevel}>
                        <SelectTrigger className="rounded-xl h-11">
                          <SelectValue placeholder="Select experience level" />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl">
                          {EXPERIENCE_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="location">Your Location</Label>
                      <div className="relative">
                        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground z-10 pointer-events-none" />
                        <AutocompleteInput
                          id="location"
                          value={location}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                            setLocation(e.target.value);
                            setLocationValid(false);
                            if (locationError) setLocationError(null);
                          }}
                          onSelect={(val) => {
                            setLocation(val);
                            setLocationValid(true);
                            setLocationError(null);
                          }}
                          dataSource={fetchLocationSuggestions}
                          debounceDelay={300}
                          dropdownDirection="down"
                          placeholder="e.g. Greater Noida, Uttar Pradesh, India"
                          className={cn("pl-10 rounded-xl h-11", locationError && "border-red-500 focus-visible:ring-red-500")}
                        />
                      </div>
                      {locationError && (
                        <p className="text-xs text-red-500 font-medium mt-1 animate-in fade-in duration-150">
                          {locationError}
                        </p>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}

              {/* Step 2: Resume & Skills */}
              {step === 2 && (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-5"
                >
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold text-foreground flex items-center gap-1.5" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Resume & Skills <Rocket className="w-5 h-5 text-primary" />
                    </h2>
                    <p className="text-muted-foreground text-sm leading-relaxed">
                      Upload your resume and JobFusion will parse it to auto-extract your skills.
                    </p>
                  </div>

                  {/* Resume Upload Box */}
                  <div 
                    onClick={handleResumeUploadClick}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                      resumeUrl 
                        ? 'border-emerald-500/40 bg-emerald-500/5' 
                        : 'border-border hover:border-primary/50 hover:bg-accent/30'
                    }`}
                  >
                    <input 
                      type="file" 
                      ref={fileInputRef} 
                      onChange={handleResumeFileChange} 
                      accept=".pdf,.docx" 
                      className="hidden" 
                    />
                    
                    {uploading ? (
                      <div className="space-y-2">
                        <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto" />
                        <p className="text-xs font-semibold">Parsing & Extracting Skills...</p>
                        <p className="text-[10px] text-muted-foreground">Uploading to Cloudinary and parsing text</p>
                      </div>
                    ) : resumeUrl ? (
                      <div className="space-y-2">
                        <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto text-emerald-500">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-bold text-foreground truncate max-w-xs mx-auto">{resumeName}</p>
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">Successfully processed! Click to replace.</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mx-auto text-primary">
                          <Upload className="w-5 h-5" />
                        </div>
                        <p className="text-xs font-semibold">Click to upload resume</p>
                        <p className="text-[10px] text-muted-foreground">PDF or DOCX • Max 5MB</p>
                      </div>
                    )}
                  </div>

                  {/* Skills tags */}
                  <div className="space-y-3">
                    <Label className="flex justify-between items-center">
                      <span>Skills ({skills.length})</span>
                      <span className="text-[10px] text-muted-foreground">Optional</span>
                    </Label>

                    {/* Skill manual input with autocomplete */}
                    <div className="space-y-1">
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <AutocompleteInput
                            id="newSkill"
                            value={newSkill}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                              setNewSkill(e.target.value);
                              setNewSkillValid(false);
                              if (newSkillError) setNewSkillError(null);
                            }}
                            onSelect={(val) => {
                              handleSelectSkill(val);
                            }}
                            dataSource="skills"
                            placeholder="Add a skill (e.g. React, Python)..."
                            className={cn("rounded-xl h-10 flex-1", newSkillError && "border-red-500 focus-visible:ring-red-500")}
                          />
                        </div>
                        <Button 
                          type="button" 
                          variant="secondary" 
                          onClick={handleAddSkill}
                          className="rounded-xl h-10 px-3.5"
                        >
                          <Plus className="w-4 h-4" />
                        </Button>
                      </div>
                      {newSkillError && (
                        <p className="text-xs text-red-500 font-medium mt-1 animate-in fade-in duration-150">
                          {newSkillError}
                        </p>
                      )}
                    </div>

                    {/* Extracted/Selected Skills list */}
                    <div className="flex flex-wrap gap-1.5 pt-1.5 max-h-32 overflow-y-auto pr-1 items-start content-start">
                      {skills.length === 0 ? (
                        <p className="text-xs text-muted-foreground italic">No skills added yet. Upload your resume or enter them manually.</p>
                      ) : (
                        skills.map((s) => (
                          <div 
                            key={s.name} 
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-muted/60 border border-border/80 text-xs font-medium text-foreground hover:bg-muted transition-colors w-max"
                          >
                            <span>{s.name}</span>
                            <button 
                              type="button" 
                              onClick={() => handleRemoveSkill(s.name)}
                              className="text-muted-foreground hover:text-destructive flex items-center justify-center rounded-full touch-auto p-0.5 shrink-0"
                              style={{ minHeight: 0, minWidth: 0 }}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Navigation Buttons */}
            <div className="flex justify-between gap-3 pt-4 border-t border-border/40 mt-6">
              {step > 1 ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handlePrevStep}
                  disabled={submitting}
                  className="rounded-xl px-5"
                >
                  <ChevronLeft className="w-4 h-4 mr-1.5" />
                  Back
                </Button>
              ) : (
                <div />
              )}

              {step < totalSteps ? (
                <Button
                  type="button"
                  onClick={handleNextStep}
                  className="rounded-xl gradient-brand text-white border-0 px-5 shadow-lg shadow-primary/10 ml-auto"
                >
                  Next
                  <ChevronRight className="w-4 h-4 ml-1.5" />
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={submitting || uploading}
                  className="rounded-xl gradient-brand text-white border-0 px-6 shadow-lg shadow-primary/10 ml-auto"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      Finish Onboarding
                      <Rocket className="w-4 h-4 ml-1.5 animate-bounce" />
                    </>
                  )}
                </Button>
              )}
            </div>
          </form>
        </motion.div>
      </div>

      {/* Footer copyright */}
      <div className="text-center text-[10px] text-muted-foreground max-w-xl mx-auto mt-6">
        &copy; {new Date().getFullYear()} JobFusion Inc. All rights reserved.
      </div>

      {/* Onboarding Completion Success Modal */}
      <AnimatePresence>
        {showSuccessModal && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: -10 }}
              className="card-premium p-8 max-w-sm w-full text-center space-y-4 shadow-2xl border border-emerald-500/30"
            >
              <div className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto text-emerald-500 animate-in zoom-in-50 duration-200">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-foreground">Onboarding Completed!</h3>
                <p className="text-xs text-muted-foreground">Your professional profile has been set up successfully.</p>
              </div>
              <div className="pt-2 flex items-center justify-center gap-2 text-xs font-semibold text-primary">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Redirecting to /resume...</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
