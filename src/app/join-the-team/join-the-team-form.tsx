'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Loader2,
  Upload,
  AlertCircle,
  FileText,
  ArrowRight,
} from 'lucide-react';
import { TEAM_ROLES, APP_RESUME_MAX_BYTES } from '@/lib/team-application-validation';

interface FieldProps {
  id: string;
  label: string;
  required?: boolean;
  optional?: boolean;
  error?: string | null;
  children: React.ReactNode;
  hint?: string;
}

const YEARS: number[] = [];
for (let y = new Date().getFullYear() + 6; y >= 1960; y--) YEARS.push(y);

const EXPERIENCE_OPTIONS = [
  'Fresher (0 years)',
  '0–1 year',
  '1–3 years',
  '3–5 years',
  '5+ years',
  'Prefer not to say',
];

const inputClasses = (hasError?: boolean) =>
  `peer w-full rounded-xl border bg-white dark:bg-card/50 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:border-primary ${
    hasError
      ? 'border-red-400 focus-visible:ring-red-400/30 focus-visible:border-red-400'
      : 'border-border/80 focus-visible:border-primary'
  }`;

const labelClasses =
  'block text-[13px] font-semibold text-foreground mb-1.5';

function Field({ id, label, required, optional, error, hint, children }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className={labelClasses}>
        {label}
        {required ? (
          <span className="text-red-500 ml-0.5" aria-hidden="true">*</span>
        ) : (
          optional && <span className="text-muted-foreground/70 ml-1 font-normal text-xs">(optional)</span>
        )}
      </label>
      {children}
      {hint && !error && <p className="mt-1.5 text-[11px] text-muted-foreground/80">{hint}</p>}
      {error && (
        <p className="mt-1.5 text-[11px] font-medium text-red-500" role="alert" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export default function JoinTheTeamForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<string>('');
  const [graduationYear, setGraduationYear] = useState<string>('');
  const [experience, setExperience] = useState<string>('');
  const [resumeName, setResumeName] = useState('');
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [yearError, setYearError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const validateResumeFile = (file: File | null): string | null => {
    if (!file) return null;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['pdf', 'docx'].includes(ext || '')) {
      return 'Resume must be a PDF or DOCX file.';
    }
    if (file.size <= 50 || file.size > APP_RESUME_MAX_BYTES) {
      return 'Resume must be between 50 bytes and 10 MB.';
    }
    return null;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setResumeName(file ? file.name : '');
    setResumeError(validateResumeFile(file));
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    setRoleError(null);
    setYearError(null);

    // Fast client-side checks for the radio/select controls before the single API call.
    if (!role) {
      setRoleError("Please select a role you'd like to apply for.");
      document.getElementById('role-group')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!graduationYear) {
      setYearError('Please select your graduation year.');
      return;
    }

    const file = (formRef.current?.querySelector('input[name="resume"]') as HTMLInputElement)?.files?.[0] || null;
    const fileProblem = validateResumeFile(file);
    if (fileProblem) {
      setResumeError(fileProblem);
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData(formRef.current!);
      const res = await fetch('/api/join-the-team', { method: 'POST', body: formData });
      const data = await res.json().catch(() => ({ success: false, error: 'Something went wrong. Please try again.' }));

      if (!res.ok || !data.success) {
        setFormError(data.error || 'Something went wrong. Please try again.');
        setSubmitting(false);
        return;
      }

      setSubmittedId(data.id || 'submitted');
      setSubmitting(false);
    } catch {
      setSubmitting(false);
      setFormError('A network error occurred. Please check your connection and try again.');
    }
  };

  // ── Success state ──
  if (submittedId) {
    return (
      <section
        aria-live="polite"
        className="max-w-xl mx-auto rounded-3xl border border-emerald-500/20 bg-white/80 dark:bg-card/40 shadow-lg p-10 text-center"
      >
        <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 mx-auto flex items-center justify-center mb-5">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-foreground font-display mb-2">Application received!</h2>
        <p className="text-sm text-muted-foreground leading-relaxed mb-6">
          Thanks for your interest in joining Gohyred. Our team reviews every application
          carefully — if there's a fit, we'll reach out soon.
        </p>
        <Link
          href="/jobs"
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-primary text-white font-semibold text-[13px] hover:opacity-90 transition-opacity"
        >
          Explore jobs while you wait <ArrowRight className="w-4 h-4" />
        </Link>
      </section>
    );
  }

  return (
    <section
      id="apply"
      aria-label="Application form"
      className="rounded-3xl border border-border/70 bg-white/80 dark:bg-card/40 shadow-xl shadow-blue-500/5 p-6 sm:p-10"
    >
      <div className="mb-8">
        <h2 className="text-xl sm:text-2xl font-bold text-foreground font-display tracking-tight">
          Apply to join our team
        </h2>
        <p className="text-sm text-muted-foreground mt-1.5 leading-relaxed">
          Tell us a little about yourself. It only takes a couple of minutes.
        </p>
      </div>

      {formError && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} noValidate={false} className="space-y-6">
        {/* Honeypot — hidden from humans, irresistible to bots */}
        <div className="hidden" aria-hidden="true">
          <label htmlFor="companyName">Company</label>
          <input id="companyName" name="companyName" type="text" tabIndex={-1} autoComplete="off" />
        </div>

        <fieldset>
          <legend className={labelClasses}>
            Which role are you applying for? <span className="text-red-500 ml-0.5">*</span>
          </legend>
          <div
            id="role-group"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            role="radiogroup"
            aria-required="true"
            aria-describedby={roleError ? 'role-group-error' : undefined}
          >
            {TEAM_ROLES.map((r) => {
              const selected = role === r;
              return (
                <label
                  key={r}
                  className={`relative flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-medium cursor-pointer transition-all select-none ${
                    selected
                      ? 'border-primary bg-primary/10 text-foreground shadow-sm'
                      : 'border-border/80 bg-white dark:bg-card/50 text-muted-foreground hover:border-primary/40 hover:bg-primary/5'
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={r}
                    checked={selected}
                    onChange={() => {
                      setRole(r);
                      setRoleError(null);
                    }}
                    className="sr-only"
                  />
                  <span
                    className={`w-4 h-4 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-colors ${
                      selected ? 'border-primary' : 'border-border'
                    }`}
                    aria-hidden="true"
                  >
                    {selected && <span className="w-2 h-2 rounded-full bg-primary" />}
                  </span>
                  <span>{r}</span>
                </label>
              );
            })}
          </div>
          {roleError && (
            <p id="role-group-error" role="alert" className="mt-2 text-[11px] font-medium text-red-500">
              {roleError}
            </p>
          )}
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <Field id="fullName" label="Full name" required>
            <input
              id="fullName"
              name="fullName"
              type="text"
              required
              maxLength={100}
              autoComplete="name"
              placeholder="Jane Doe"
              className={inputClasses()}
            />
          </Field>

          <Field id="email" label="Email address" required>
            <input
              id="email"
              name="email"
              type="email"
              required
              maxLength={150}
              autoComplete="email"
              placeholder="jane@example.com"
              className={inputClasses()}
            />
          </Field>

          <Field id="phone" label="Phone number" required>
            <input
              id="phone"
              name="phone"
              type="tel"
              required
              maxLength={30}
              autoComplete="tel"
              placeholder="+91 98765 43210"
              className={inputClasses()}
            />
          </Field>

          <Field id="location" label="Location" optional>
            <input
              id="location"
              name="location"
              type="text"
              maxLength={120}
              autoComplete="address-level2"
              placeholder="Bengaluru, India"
              className={inputClasses()}
            />
          </Field>

          <Field id="college" label="College / University" required>
            <input
              id="college"
              name="college"
              type="text"
              required
              maxLength={150}
              placeholder="Indian Institute of Technology"
              className={inputClasses()}
            />
          </Field>

          <Field id="course" label="Course / Degree" required>
            <input
              id="course"
              name="course"
              type="text"
              required
              maxLength={150}
              placeholder="B.Tech in Computer Science"
              className={inputClasses()}
            />
          </Field>

          <Field id="graduationYear" label="Graduation year" required error={yearError}>
            <select
              id="graduationYear"
              name="graduationYear"
              required
              value={graduationYear}
              onChange={(e) => {
                setGraduationYear(e.target.value);
                setYearError(null);
              }}
              className={inputClasses(Boolean(yearError))}
            >
              <option value="" disabled>
                Select year
              </option>
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </Field>

          <Field id="experience" label="Experience" optional>
            <select
              id="experience"
              name="experience"
              value={experience}
              onChange={(e) => setExperience(e.target.value)}
              className={inputClasses()}
            >
              <option value="" disabled>
                Select level
              </option>
              {EXPERIENCE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>

          <Field id="linkedinUrl" label="LinkedIn URL" optional hint="e.g. linkedin.com/in/janedoe">
            <input
              id="linkedinUrl"
              name="linkedinUrl"
              type="text"
              inputMode="url"
              maxLength={500}
              placeholder="linkedin.com/in/janedoe"
              className={inputClasses()}
            />
          </Field>

          <Field id="githubUrl" label="GitHub URL" optional hint="e.g. github.com/janedoe">
            <input
              id="githubUrl"
              name="githubUrl"
              type="text"
              inputMode="url"
              maxLength={500}
              placeholder="github.com/janedoe"
              className={inputClasses()}
            />
          </Field>

          <Field id="portfolioUrl" label="Portfolio URL" optional hint="e.g. janedoe.dev">
            <input
              id="portfolioUrl"
              name="portfolioUrl"
              type="text"
              inputMode="url"
              maxLength={500}
              placeholder="https://janedoe.dev"
              className={inputClasses()}
            />
          </Field>
        </div>

        <Field
          id="introduction"
          label="Short introduction / why Gohyred"
          optional
          hint="A few sentences about what excites you and why you'd be a great fit."
        >
          <textarea
            id="introduction"
            name="introduction"
            rows={4}
            maxLength={2000}
            placeholder="I'm passionate about building products that help people find work they love…"
            className={`${inputClasses()} resize-y`}
          />
        </Field>

        <div>
          <span className={labelClasses}>Resume {<span className="text-muted-foreground/70 ml-1 font-normal text-xs">(optional)</span>}</span>
          <label
            htmlFor="resume"
            className={`flex items-center gap-3 rounded-xl border border-dashed px-4 py-5 cursor-pointer transition-colors ${
              resumeError ? 'border-red-400 bg-red-500/5' : 'border-border/80 bg-white dark:bg-card/50 hover:border-primary/40 hover:bg-primary/5'
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                {resumeName ? (
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-primary" /> {resumeName}
                  </span>
                ) : (
                  'Upload your resume'
                )}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">PDF or DOCX, up to 10 MB</p>
            </div>
            <input
              id="resume"
              name="resume"
              type="file"
              accept=".pdf,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={handleFileChange}
            />
          </label>
          {resumeError && (
            <p role="alert" className="mt-1.5 text-[11px] font-medium text-red-500">
              {resumeError}
            </p>
          )}
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 px-8 py-3 rounded-full bg-primary text-white font-semibold text-sm shadow-lg shadow-primary/20 transition-all hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Submitting application…
              </>
            ) : (
              <>
                <Check className="w-4 h-4" /> Submit application
              </>
            )}
          </button>
          <p className="mt-3 text-[11px] text-muted-foreground/80">
            By applying you agree to be contacted by the Gohyred team about this role.
          </p>
        </div>
      </form>
    </section>
  );
}