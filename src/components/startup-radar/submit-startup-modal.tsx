'use client';

import React, { useState, useMemo } from 'react';
import {
  Building2,
  Globe,
  Briefcase,
  Tag,
  MapPin,
  Calendar,
  Mail,
  Upload,
  X,
  CheckCircle2,
  Loader2,
  AlertCircle,
  ImageIcon
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { SECTORS } from '@/lib/startup-radar/constants';

interface SubmitStartupModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail?: string;
}

const ALLOWED_LOGO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const CURRENT_YEAR = new Date().getFullYear();

// Reusable categories directly from existing Startup Radar filter sectors
const CATEGORIES = SECTORS.filter(s => s !== 'All Sectors');

function SubmitStartupModalComponent({ isOpen, onClose, userEmail }: SubmitStartupModalProps) {
  // Form Field States
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [hiringUrl, setHiringUrl] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [foundedYear, setFoundedYear] = useState('');
  const [email, setEmail] = useState(userEmail || '');

  // Logo file state
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // UI Flow States
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [submittedData, setSubmittedData] = useState<any>(null);

  React.useEffect(() => {
    if (userEmail && !email) {
      setEmail(userEmail);
    }
  }, [userEmail, email]);

  // Clear & reset all form inputs
  const resetForm = () => {
    setName('');
    setWebsite('');
    setHiringUrl('');
    setDescription('');
    setCategory('');
    setLocation('');
    setFoundedYear('');
    setEmail(userEmail || '');
    setLogoFile(null);
    setLogoPreviewUrl(null);
    setLogoError(null);
    setSubmitError(null);
    setTouched({});
    setIsSubmitting(false);
    setIsSuccess(false);
    setSubmittedData(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  // Field Validation Calculations
  const errors = useMemo(() => {
    const errs: Record<string, string> = {};

    // 1. Startup Name Validation
    const trimmedName = name.trim();
    if (!trimmedName) {
      errs.name = 'Startup name is required.';
    } else if (trimmedName.length < 2) {
      errs.name = 'Startup name must be at least 2 characters.';
    } else if (trimmedName.length > 100) {
      errs.name = 'Startup name cannot exceed 100 characters.';
    }

    // 2. Website Validation
    const trimmedWebsite = website.trim();
    if (!trimmedWebsite) {
      errs.website = 'Website URL is required.';
    } else if (trimmedWebsite.length > 500) {
      errs.website = 'Website URL cannot exceed 500 characters.';
    } else if (!/^https?:\/\//i.test(trimmedWebsite)) {
      errs.website = 'Website URL must begin with http:// or https://';
    } else {
      try {
        new URL(trimmedWebsite);
      } catch {
        errs.website = 'Please enter a valid website URL.';
      }
    }

    // 2b. Hiring / Careers Link Validation (Optional)
    const trimmedHiringUrl = hiringUrl.trim();
    if (trimmedHiringUrl) {
      if (trimmedHiringUrl.length > 500) {
        errs.hiringUrl = 'Hiring link cannot exceed 500 characters.';
      } else if (!/^https?:\/\//i.test(trimmedHiringUrl)) {
        errs.hiringUrl = 'Hiring link must begin with http:// or https://';
      } else {
        try {
          new URL(trimmedHiringUrl);
        } catch {
          errs.hiringUrl = 'Please enter a valid hiring link URL.';
        }
      }
    }

    // 3. Short Description Validation
    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      errs.description = 'Short description is required.';
    } else if (trimmedDesc.length < 20) {
      errs.description = 'Short description must be at least 20 characters.';
    } else if (trimmedDesc.length > 500) {
      errs.description = 'Short description cannot exceed 500 characters.';
    }

    // 4. Category Validation
    const trimmedCat = category.trim();
    if (!trimmedCat) {
      errs.category = 'Please select a category.';
    } else if (trimmedCat.length < 2 || trimmedCat.length > 50) {
      errs.category = 'Category must be between 2 and 50 characters.';
    }

    // 5. Location Validation (Optional)
    const trimmedLoc = location.trim();
    if (trimmedLoc.length > 100) {
      errs.location = 'Location cannot exceed 100 characters.';
    }

    // 6. Founded Year Validation (Optional)
    if (foundedYear.trim()) {
      const yearNum = parseInt(foundedYear.trim(), 10);
      if (isNaN(yearNum) || !/^\d{4}$/.test(foundedYear.trim())) {
        errs.foundedYear = 'Founded year must be a 4-digit number.';
      } else if (yearNum < 1800 || yearNum > CURRENT_YEAR) {
        errs.foundedYear = `Founded year must be between 1800 and ${CURRENT_YEAR}.`;
      }
    }

    // 7. Submitter Email Validation
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      errs.email = 'Submitter email is required.';
    } else if (trimmedEmail.length > 254) {
      errs.email = 'Email address cannot exceed 254 characters.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errs.email = 'Please enter a valid email address.';
    }

    return errs;
  }, [name, website, hiringUrl, description, category, location, foundedYear, email]);

  const isValid = Object.keys(errors).length === 0 && !logoError;

  const markTouched = (field: string) => {
    setTouched(prev => ({ ...prev, [field]: true }));
  };

  // Logo file selection and validation (Frontend preview only)
  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLogoError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_LOGO_TYPES.includes(file.type.toLowerCase())) {
      setLogoError('Invalid file type. Only JPG, PNG, and WebP images are allowed.');
      return;
    }

    if (file.size > MAX_LOGO_SIZE_BYTES) {
      setLogoError('File size exceeds the 2 MB limit.');
      return;
    }

    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      setLogoPreviewUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    setLogoFile(null);
    setLogoPreviewUrl(null);
    setLogoError(null);
  };

  // Real backend submission handling
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setSubmitError(null);

    // Mark all fields as touched to trigger inline errors if any invalid
    const allTouched: Record<string, boolean> = {
      name: true,
      website: true,
      hiringUrl: true,
      description: true,
      category: true,
      location: true,
      foundedYear: true,
      email: true
    };
    setTouched(allTouched);

    if (!isValid) return;

    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('name', name.trim());
      formData.append('website', website.trim());
      if (hiringUrl.trim()) formData.append('hiringUrl', hiringUrl.trim());
      formData.append('description', description.trim());
      formData.append('category', category.trim());
      if (location.trim()) formData.append('location', location.trim());
      if (foundedYear.trim()) formData.append('foundedYear', foundedYear.trim());
      formData.append('email', email.trim().toLowerCase());
      if (logoFile) formData.append('logo', logoFile);

      const res = await fetch('/api/map/startups/submit', {
        method: 'POST',
        body: formData,
      });

      let data: any = null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      }

      if (res.ok && data?.success) {
        setSubmittedData({
          name: name.trim(),
          website: website.trim(),
          hiringUrl: hiringUrl.trim() || null,
          category: category.trim(),
          submitterEmail: email.trim().toLowerCase(),
          foundedYear: foundedYear.trim() || null,
          location: location.trim() || null,
          logoFileName: logoFile ? logoFile.name : null,
        });
        setIsSuccess(true);
      } else {
        const fallbackMsg = res.status >= 500
          ? 'Server error occurred while submitting. Please try again later.'
          : 'Failed to submit startup. Please check your entries.';
        setSubmitError(data?.error || fallbackMsg);
      }
    } catch (err) {
      console.error('[Startup Submit Error]:', err);
      setSubmitError('Network error occurred. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
      <DialogContent className="z-[100000] w-[calc(100%-1.5rem)] sm:w-full max-w-2xl max-h-[85vh] sm:max-h-[90vh] overflow-y-auto p-4 sm:p-6 bg-card/98 sm:bg-card/95 backdrop-blur-xs sm:backdrop-blur-xl border-border/80 shadow-2xl rounded-2xl">
        <DialogHeader className="space-y-2 text-left pr-6 sm:pr-8">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20 flex-shrink-0 mt-0.5">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0 pr-4 sm:pr-0">
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  Submit Your Startup
                </DialogTitle>
                <Badge variant="outline" className="text-[10px] font-semibold uppercase tracking-wider text-primary border-primary/30 bg-primary/5 whitespace-nowrap">
                  Startup Radar
                </Badge>
              </div>
              <DialogDescription className="text-xs text-muted-foreground leading-normal">
                Submit your startup to be listed in the Delhi NCR Startup Radar directory. Submissions undergo quick admin verification.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {isSuccess ? (
          /* ─── Success View ─── */
          <div className="py-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-foreground">Startup Submission Received!</h3>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Thank you for submitting <span className="font-semibold text-foreground">&quot;{submittedData?.name}&quot;</span>. Your startup is pending review by our moderation team.
              </p>
            </div>

            {/* Payload summary card */}
            <div className="bg-muted/40 border border-border/60 rounded-xl p-4 text-left space-y-2 max-w-lg mx-auto text-xs">
              <div className="font-semibold text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border/40 pb-1.5">
                Submitted Startup Summary
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-muted-foreground">
                <div><span className="font-medium text-foreground">Name:</span> {submittedData?.name}</div>
                <div><span className="font-medium text-foreground">Category:</span> {submittedData?.category}</div>
                <div className="col-span-1 sm:col-span-2 truncate"><span className="font-medium text-foreground">Website:</span> {submittedData?.website}</div>
                {submittedData?.hiringUrl && (
                  <div className="col-span-1 sm:col-span-2 truncate"><span className="font-medium text-foreground">Hiring Link:</span> {submittedData?.hiringUrl}</div>
                )}
                <div><span className="font-medium text-foreground">Email:</span> {submittedData?.submitterEmail}</div>
                <div><span className="font-medium text-foreground">Founded:</span> {submittedData?.foundedYear || 'N/A'}</div>
                {submittedData?.location && (
                  <div className="col-span-1 sm:col-span-2"><span className="font-medium text-foreground">Location:</span> {submittedData?.location}</div>
                )}
                {submittedData?.logoFileName && (
                  <div className="col-span-1 sm:col-span-2 text-emerald-500 font-medium flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5" /> Logo attached: {submittedData?.logoFileName}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={resetForm}
                className="rounded-xl text-xs font-semibold"
              >
                Submit Another Startup
              </Button>
              <Button
                size="sm"
                onClick={handleClose}
                className="rounded-xl text-xs font-semibold bg-primary text-primary-foreground"
              >
                Done
              </Button>
            </div>
          </div>
        ) : (
          /* ─── Form Controls ─── */
          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4 pt-1 sm:pt-2">
            {submitError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{submitError}</span>
              </div>
            )}
            {/* Grid Layout for Compact Inputs */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">

              {/* 1. Startup Name */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-name" className="text-xs font-semibold flex items-center gap-1">
                    Startup Name <span className="text-red-500">*</span>
                  </Label>
                  <span className="text-[10px] text-muted-foreground">{name.length}/100</span>
                </div>
                <div className="relative">
                  <Building2 className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="startup-name"
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 100))}
                    onBlur={() => markTouched('name')}
                    placeholder="e.g. Acme Tech"
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                {touched.name && errors.name && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.name}
                  </p>
                )}
              </div>

              {/* 2. Submitter Email */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="submitter-email" className="text-xs font-semibold flex items-center gap-1">
                    Submitter Email <span className="text-red-500">*</span>
                  </Label>
                  <span className="text-[10px] text-muted-foreground">{email.length}/254</span>
                </div>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="submitter-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value.slice(0, 254))}
                    onBlur={() => markTouched('email')}
                    placeholder="founder@startup.com"
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                {touched.email && errors.email && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.email}
                  </p>
                )}
              </div>

              {/* 3. Website */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-website" className="text-xs font-semibold flex items-center gap-1">
                    Website URL <span className="text-red-500">*</span>
                  </Label>
                  <span className="text-[10px] text-muted-foreground">{website.length}/500</span>
                </div>
                <div className="relative">
                  <Globe className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="startup-website"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value.slice(0, 500))}
                    onBlur={() => markTouched('website')}
                    placeholder="https://acme.io"
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                {touched.website && errors.website && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.website}
                  </p>
                )}
              </div>

              {/* 4. Hiring / Careers Link (Optional) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-hiring-url" className="text-xs font-semibold flex items-center gap-1">
                    Hiring / Careers Link <span className="text-[10px] text-muted-foreground font-normal">(Optional)</span>
                  </Label>
                  <span className="text-[10px] text-muted-foreground">{hiringUrl.length}/500</span>
                </div>
                <div className="relative">
                  <Briefcase className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="startup-hiring-url"
                    value={hiringUrl}
                    onChange={(e) => setHiringUrl(e.target.value.slice(0, 500))}
                    onBlur={() => markTouched('hiringUrl')}
                    placeholder="https://acme.io/careers or job link"
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                  Optional — add your company careers page or a direct link to an open job.
                </p>
                {touched.hiringUrl && errors.hiringUrl && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.hiringUrl}
                  </p>
                )}
              </div>

              {/* 4. Category */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-category" className="text-xs font-semibold flex items-center gap-1">
                    Category <span className="text-red-500">*</span>
                  </Label>
                </div>
                <div className="relative">
                  <Tag className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none z-10" />
                  <select
                    id="startup-category"
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      markTouched('category');
                    }}
                    onBlur={() => markTouched('category')}
                    className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-border/60 bg-muted/30 text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50 transition-all appearance-none cursor-pointer"
                  >
                    <option value="" disabled className="bg-background text-muted-foreground">Select a category...</option>
                    {CATEGORIES.map(cat => (
                      <option key={cat} value={cat} className="bg-background text-foreground">{cat}</option>
                    ))}
                  </select>
                </div>
                {touched.category && errors.category && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.category}
                  </p>
                )}
              </div>

              {/* 5. Location (Optional) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-location" className="text-xs font-semibold flex items-center gap-1">
                    Location <span className="text-[10px] text-muted-foreground font-normal">(Optional)</span>
                  </Label>
                  <span className="text-[10px] text-muted-foreground">{location.length}/100</span>
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="startup-location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value.slice(0, 100))}
                    onBlur={() => markTouched('location')}
                    placeholder="e.g. Gurugram, India"
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                {touched.location && errors.location && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.location}
                  </p>
                )}
              </div>

              {/* 6. Founded Year (Optional) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="startup-year" className="text-xs font-semibold flex items-center gap-1">
                    Founded Year <span className="text-[10px] text-muted-foreground font-normal">(Optional)</span>
                  </Label>
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="startup-year"
                    type="number"
                    min="1800"
                    max={CURRENT_YEAR}
                    value={foundedYear}
                    onChange={(e) => setFoundedYear(e.target.value)}
                    onBlur={() => markTouched('foundedYear')}
                    placeholder={`e.g. 2022 (1800 - ${CURRENT_YEAR})`}
                    className="pl-9 h-9 text-xs rounded-xl border-border/60 bg-muted/30"
                  />
                </div>
                {touched.foundedYear && errors.foundedYear && (
                  <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                    <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.foundedYear}
                  </p>
                )}
              </div>

            </div>

            {/* 7. Short Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="startup-description" className="text-xs font-semibold flex items-center gap-1">
                  Short Description <span className="text-red-500">*</span>
                </Label>
                <span className="text-[10px] text-muted-foreground">{description.length}/500</span>
              </div>
              <Textarea
                id="startup-description"
                value={description}
                onChange={(e) => setDescription(e.target.value.slice(0, 500))}
                onBlur={() => markTouched('description')}
                maxLength={500}
                rows={3}
                placeholder="What does your startup build? Describe key product, market, or mission in 20-500 characters..."
                className="text-xs rounded-xl border-border/60 bg-muted/30 resize-none"
              />
              {touched.description && errors.description && (
                <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                  <AlertCircle className="w-3 h-3 flex-shrink-0" /> {errors.description}
                </p>
              )}
            </div>

            {/* 8. Logo Upload (Frontend state & preview only) */}
            <div className="space-y-1.5 pt-1">
              <Label className="text-xs font-semibold flex items-center gap-1">
                Logo <span className="text-[10px] text-muted-foreground font-normal">(Optional · JPG, PNG, WebP · Max 2MB)</span>
              </Label>

              {logoPreviewUrl ? (
                <div className="flex items-center justify-between p-3 rounded-xl border border-border/70 bg-muted/30">
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={logoPreviewUrl}
                      alt="Logo Preview"
                      className="w-10 h-10 object-contain rounded-lg border border-border/60 bg-background p-1"
                    />
                    <div className="text-xs">
                      <p className="font-semibold text-foreground truncate max-w-[200px]">{logoFile?.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {logoFile ? `${(logoFile.size / (1024 * 1024)).toFixed(2)} MB` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="cursor-pointer">
                      <span className="text-[11px] font-semibold text-primary hover:underline">Replace</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleLogoChange}
                        className="hidden"
                      />
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleRemoveLogo}
                      className="h-7 w-7 rounded-lg text-muted-foreground hover:text-red-500"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-border/70 hover:border-primary/50 rounded-xl bg-muted/20 hover:bg-muted/40 cursor-pointer transition-all">
                  <div className="flex items-center gap-2 text-muted-foreground text-xs font-medium">
                    <Upload className="w-4 h-4 text-primary" />
                    <span>Click to select logo file</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground/70 mt-0.5">JPG, PNG, or WebP up to 2 MB</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleLogoChange}
                    className="hidden"
                  />
                </label>
              )}

              {logoError && (
                <p className="text-[11px] text-red-500 flex items-center gap-1 mt-0.5">
                  <AlertCircle className="w-3 h-3 flex-shrink-0" /> {logoError}
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/50">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClose}
                disabled={isSubmitting}
                className="rounded-xl text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting}
                className="rounded-xl text-xs font-semibold bg-primary text-primary-foreground min-w-[120px]"
              >
                {isSubmitting ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Processing...
                  </span>
                ) : (
                  'Submit Startup'
                )}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export const SubmitStartupModal = React.memo(SubmitStartupModalComponent);

