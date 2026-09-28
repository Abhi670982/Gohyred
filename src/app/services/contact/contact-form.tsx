"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { SERVICES } from "../sections-static";

export function ContactForm() {
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");
  
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("submitting");
    setErrorMessage("");

    const formData = new FormData(e.currentTarget);
    const data = {
      fullName: formData.get("fullName"),
      companyName: formData.get("companyName"),
      email: formData.get("email"),
      phone: formData.get("phone"),
      website: formData.get("website"),
      linkedin: formData.get("linkedin"),
      services: formData.getAll("services"),
      projectStage: formData.get("projectStage"),
      timeline: formData.get("timeline"),
      budget: formData.get("budget"),
      preferredContact: formData.get("preferredContact"),
      description: formData.get("description"),
      honeypot: formData.get("honeypot"),
    };

    try {
      const res = await fetch("/api/services/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setStatus("error");
        setErrorMessage(json.message || "An error occurred while submitting.");
      } else {
        setStatus("success");
      }
    } catch (err) {
      console.error(err);
      setStatus("error");
      setErrorMessage("Network error. Please try again.");
    }
  }

  if (status === "success") {
    return (
      <div className="text-center py-10 animate-hero-fade-in">
        <div className="mx-auto w-16 h-16 bg-primary/10 text-primary rounded-full flex items-center justify-center mb-6">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-foreground mb-4">Thanks for reaching out!</h2>
        <p className="text-muted-foreground mb-8 max-w-md mx-auto">
          We&apos;ve received your project details. Our team will review your inquiry and get back to you shortly.
        </p>
        <Link
          href="/services"
          className="btn-touch inline-flex items-center justify-center rounded-xl border border-border bg-transparent px-6 py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
        >
          Back to Services
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8 animate-hero-fade-in">
      {/* Honeypot field - hidden from real users */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="honeypot">Leave this field empty if you are human</label>
        <input type="text" id="honeypot" name="honeypot" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="space-y-6">
        <h3 className="text-lg font-semibold border-b border-border/60 pb-2">Client Details</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="fullName" className="text-sm font-medium">Full Name <span className="text-destructive">*</span></label>
            <input required id="fullName" name="fullName" type="text" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="John Doe" />
          </div>
          <div className="space-y-2">
            <label htmlFor="companyName" className="text-sm font-medium">Business / Company Name <span className="text-destructive">*</span></label>
            <input required id="companyName" name="companyName" type="text" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="Acme Corp" />
          </div>
          <div className="space-y-2">
            <label htmlFor="email" className="text-sm font-medium">Email Address <span className="text-destructive">*</span></label>
            <input required id="email" name="email" type="email" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="john@acme.com" />
          </div>
          <div className="space-y-2">
            <label htmlFor="phone" className="text-sm font-medium">Phone / WhatsApp <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <input id="phone" name="phone" type="text" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="+1 234 567 8900" />
          </div>
          <div className="space-y-2">
            <label htmlFor="website" className="text-sm font-medium">Website URL <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <input id="website" name="website" type="url" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="https://acme.com" />
          </div>
          <div className="space-y-2">
            <label htmlFor="linkedin" className="text-sm font-medium">LinkedIn URL <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <input id="linkedin" name="linkedin" type="url" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" placeholder="https://linkedin.com/in/..." />
          </div>
        </div>
      </div>

      <div className="space-y-6">
        <h3 className="text-lg font-semibold border-b border-border/60 pb-2">Project Details</h3>
        
        <div className="space-y-3">
          <label className="text-sm font-medium">What can we help you with? <span className="text-muted-foreground font-normal">(Select all that apply)</span></label>
          <div className="grid sm:grid-cols-2 gap-3">
            {SERVICES.map((s) => (
              <label key={s.title} className="flex items-start gap-3 cursor-pointer p-3 rounded-xl border border-border bg-background hover:bg-muted/50 transition-colors">
                <input type="checkbox" name="services" value={s.title} className="mt-1 w-4 h-4 rounded border-border text-primary focus:ring-primary" />
                <span className="text-sm font-medium">{s.title}</span>
              </label>
            ))}
            <label className="flex items-start gap-3 cursor-pointer p-3 rounded-xl border border-border bg-background hover:bg-muted/50 transition-colors">
              <input type="checkbox" name="services" value="Other" className="mt-1 w-4 h-4 rounded border-border text-primary focus:ring-primary" />
              <span className="text-sm font-medium">Other</span>
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="description" className="text-sm font-medium">Tell us about your project <span className="text-destructive">*</span></label>
          <textarea required id="description" name="description" rows={5} className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 resize-y" placeholder="What are you looking to build or improve?&#10;What problem are you trying to solve?&#10;What are the key requirements?" />
        </div>

        <div className="grid sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="projectStage" className="text-sm font-medium">Project Stage <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <select id="projectStage" name="projectStage" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <option value="">Select a stage</option>
              <option value="Idea / Planning">Idea / Planning</option>
              <option value="MVP">MVP</option>
              <option value="Existing Product">Existing Product</option>
              <option value="Scaling">Scaling</option>
              <option value="Redesign / Improvement">Redesign / Improvement</option>
              <option value="Other">Other</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="timeline" className="text-sm font-medium">Timeline <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <select id="timeline" name="timeline" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <option value="">Select a timeline</option>
              <option value="ASAP">ASAP</option>
              <option value="Within 1 month">Within 1 month</option>
              <option value="1–3 months">1–3 months</option>
              <option value="3–6 months">3–6 months</option>
              <option value="Flexible">Flexible</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="budget" className="text-sm font-medium">Budget <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <select id="budget" name="budget" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <option value="">Select a range</option>
              <option value="Not decided yet">Not decided yet</option>
              <option value="Under $5k">Under $5k</option>
              <option value="$5k–$10k">$5k–$10k</option>
              <option value="$10k–$25k">$10k–$25k</option>
              <option value="$25k+">$25k+</option>
              <option value="Prefer to discuss">Prefer to discuss</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="preferredContact" className="text-sm font-medium">Preferred Contact Method <span className="text-muted-foreground font-normal">(Optional)</span></label>
            <select id="preferredContact" name="preferredContact" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <option value="">Select preference</option>
              <option value="Email">Email</option>
              <option value="Phone">Phone</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Video Call">Video Call</option>
            </select>
          </div>
        </div>
      </div>

      {status === "error" && (
        <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm font-medium">
          {errorMessage}
        </div>
      )}

      <div className="pt-4 border-t border-border/60">
        <button
          type="submit"
          disabled={status === "submitting"}
          className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-8 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity w-full sm:w-auto disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {status === "submitting" ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Sending...
            </>
          ) : (
            "Send Project Inquiry"
          )}
        </button>
      </div>
    </form>
  );
}
