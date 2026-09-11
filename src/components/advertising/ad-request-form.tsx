'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, Check, Upload, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface AdRequestFormProps {
  open: boolean;
  onClose: () => void;
}

export default function AdRequestForm({ open, onClose }: AdRequestFormProps) {
  const [mounted, setMounted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  // Form state
  const [companyName, setCompanyName] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [description, setDescription] = useState('');
  const [industry, setIndustry] = useState('');
  const [location, setLocation] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [adTitle, setAdTitle] = useState('');
  const [adDescription, setAdDescription] = useState('');
  const [ctaText, setCtaText] = useState('Learn More');
  const [destinationUrl, setDestinationUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [placement, setPlacement] = useState('both');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(() => new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  // Escape to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const canSubmit = companyName && companyWebsite && companyEmail && description
    && adTitle && adDescription && destinationUrl && startDate && endDate
    && contactName && contactEmail && termsAccepted && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/advertising/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName, companyWebsite, companyEmail, companyPhone,
          logoUrl, description, industry, location, linkedinUrl,
          adTitle, adDescription, ctaText, destinationUrl, bannerUrl,
          placement, startDate, endDate,
          contactName, contactEmail, contactPhone,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
      } else {
        setError(data.error || 'Failed to submit request.');
      }
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!mounted || !open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className={cn(
        'relative bg-card dark:bg-zinc-950 rounded-2xl shadow-2xl border border-border/80',
        'w-full max-w-2xl max-h-[90vh] flex flex-col',
        'transition-all duration-200',
        open ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
      )}>
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border/40 flex-shrink-0">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-lg font-bold text-foreground">Promote Your Company</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Reach professionals actively exploring jobs and startups on Gohyred.
              </p>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {submitted ? (
            <div className="flex flex-col items-center justify-center py-12 space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center">
                <Check className="w-6 h-6 text-emerald-500" />
              </div>
              <h3 className="text-base font-bold text-foreground">Promotion Submitted for Review</h3>
              <p className="text-sm text-muted-foreground text-center max-w-sm">
                Thank you! Your startup promotion request has been sent to our admin team for review.
                Once approved by the admin, your banner will immediately go live on Gohyred.
              </p>
              <Button variant="outline" size="sm" onClick={onClose} className="rounded-xl text-xs mt-2">Close</Button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Section 1: Company */}
              <Section title="Company Information">
                <Field label="Company Name" required>
                  <Input value={companyName} onChange={e => setCompanyName(e.target.value)} placeholder="Acme Inc" className="h-9 text-xs" />
                </Field>
                <Field label="Website" required>
                  <Input value={companyWebsite} onChange={e => setCompanyWebsite(e.target.value)} placeholder="https://acme.com" className="h-9 text-xs" />
                </Field>
                <Field label="Email" required>
                  <Input type="email" value={companyEmail} onChange={e => setCompanyEmail(e.target.value)} placeholder="hello@acme.com" className="h-9 text-xs" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Phone">
                    <Input value={companyPhone} onChange={e => setCompanyPhone(e.target.value)} placeholder="+91 ..." className="h-9 text-xs" />
                  </Field>
                  <Field label="Industry">
                    <Input value={industry} onChange={e => setIndustry(e.target.value)} placeholder="AI, SaaS, FinTech..." className="h-9 text-xs" />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Location">
                    <Input value={location} onChange={e => setLocation(e.target.value)} placeholder="Gurugram, India" className="h-9 text-xs" />
                  </Field>
                  <Field label="LinkedIn URL">
                    <Input value={linkedinUrl} onChange={e => setLinkedinUrl(e.target.value)} placeholder="https://linkedin.com/..." className="h-9 text-xs" />
                  </Field>
                </div>
                <Field label="Logo URL">
                  <Input value={logoUrl} onChange={e => setLogoUrl(e.target.value)} placeholder="https://..." className="h-9 text-xs" />
                </Field>
                <Field label="Company Description" required>
                  <textarea value={description} onChange={e => setDescription(e.target.value.slice(0, 1000))} rows={2} placeholder="Brief description of your company..." className="w-full px-3 py-2 rounded-lg text-xs bg-background border border-border/50 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/30 resize-none" />
                </Field>
              </Section>

              {/* Section 2: Advertisement */}
              <Section title="Advertisement">
                <Field label="Ad Title" required>
                  <Input value={adTitle} onChange={e => setAdTitle(e.target.value)} placeholder="We're hiring!" className="h-9 text-xs" />
                </Field>
                <Field label="Short Description" required>
                  <textarea value={adDescription} onChange={e => setAdDescription(e.target.value.slice(0, 500))} rows={2} placeholder="Join our team..." className="w-full px-3 py-2 rounded-lg text-xs bg-background border border-border/50 text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/30 resize-none" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="CTA Text">
                    <Input value={ctaText} onChange={e => setCtaText(e.target.value)} placeholder="Learn More" className="h-9 text-xs" />
                  </Field>
                  <Field label="Destination URL" required>
                    <Input value={destinationUrl} onChange={e => setDestinationUrl(e.target.value)} placeholder="https://careers.acme.com" className="h-9 text-xs" />
                  </Field>
                </div>
                <Field label="Banner Image URL (Optional)">
                  <Input value={bannerUrl} onChange={e => setBannerUrl(e.target.value)} placeholder="https://... (image banner URL)" className="h-9 text-xs" />
                </Field>
              </Section>

              {/* Section 3: Campaign */}
              <Section title="Campaign">
                <Field label="Placement" required>
                  <div className="flex gap-2">
                    {[
                      { value: 'startup-radar', label: 'Startup Radar' },
                      { value: 'jobs', label: 'Jobs Page' },
                      { value: 'both', label: 'Both' },
                    ].map(opt => (
                      <button key={opt.value} onClick={() => setPlacement(opt.value)}
                        className={cn('px-3 py-1.5 rounded-lg text-[10px] font-medium border transition-all',
                          placement === opt.value
                            ? 'bg-primary/10 text-primary border-primary/30'
                            : 'border-border/50 text-muted-foreground hover:border-border'
                        )}>{opt.label}</button>
                    ))}
                  </div>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Start Date" required>
                    <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="h-9 text-xs" />
                  </Field>
                  <Field label="End Date" required>
                    <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="h-9 text-xs" />
                  </Field>
                </div>
              </Section>

              {/* Section 4: Contact */}
              <Section title="Contact Person">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Name" required>
                    <Input value={contactName} onChange={e => setContactName(e.target.value)} placeholder="John Doe" className="h-9 text-xs" />
                  </Field>
                  <Field label="Email" required>
                    <Input type="email" value={contactEmail} onChange={e => setContactEmail(e.target.value)} placeholder="john@acme.com" className="h-9 text-xs" />
                  </Field>
                </div>
                <Field label="Phone">
                  <Input value={contactPhone} onChange={e => setContactPhone(e.target.value)} placeholder="+91 ..." className="h-9 text-xs" />
                </Field>
              </Section>

              {/* Terms */}
              <label className="flex items-start gap-2 cursor-pointer">
                <input type="checkbox" checked={termsAccepted} onChange={e => setTermsAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-border/60 text-primary focus:ring-primary/30" />
                <span className="text-[10px] text-muted-foreground leading-relaxed">
                  I confirm that the information provided is accurate and I agree to Gohyred&apos;s advertising terms.
                </span>
              </label>

              {error && <p className="text-[11px] text-red-500 font-medium">{error}</p>}

              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Submit your request and the Gohyred team will review it and contact you regarding next steps.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        {!submitted && (
          <div className="px-6 py-3 border-t border-border/40 flex-shrink-0 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="h-8 px-3 text-xs rounded-lg">Cancel</Button>
            <Button onClick={handleSubmit} disabled={!canSubmit}
              className="h-8 px-4 text-xs rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed gap-1.5">
              {submitting ? <><Loader2 className="w-3 h-3 animate-spin" />Submitting...</> : 'Submit Advertising Request'}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">{title}</h3>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-[10px] font-medium text-muted-foreground mb-1 block">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}
