import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | Gohyred',
  description: 'Privacy Policy for Gohyred.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen pt-24 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-3xl p-8 sm:p-12 shadow-sm relative overflow-hidden">
          
          {/* Header */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Privacy </span>
              Policy
            </h1>
            <p className="text-muted-foreground text-sm font-medium">Last Updated: August 24, 2026</p>
          </div>
          
          <div className="space-y-10">
            
            {/* Overview */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Overview
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This Privacy Policy explains how Gohyred collects, uses, stores, and protects the personal information you share with us when you use our platform.
              </p>
            </section>
            
            {/* Information We Collect */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Information We Collect
              </h2>
              <ul className="space-y-4">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground font-semibold">Information you provide directly</strong> — your name, email address, and the contents of your uploaded resume.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground font-semibold">Information collected automatically</strong> — job search activity, saved listings, visited job pages, and general usage patterns.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* How We Use Your Information */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                How We Use Your Information
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We use this information to power core features of Gohyred, including:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Parsing your resume to build your profile.</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Matching you against relevant job openings.</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Tracking your application history.</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Generating the analytics shown on your dashboard.</span>
                </li>
              </ul>
            </section>
            
            {/* Third-Party Data Sharing */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Third-Party Data Sharing
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Where applicable, this policy explains how data may be shared with or sourced from third-party job platforms (like LinkedIn, Indeed, or Wellfound) as part of our aggregation service.
              </p>
            </section>

            {/* Your Rights and Controls */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Your Rights and Controls
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This section outlines the controls you have over your personal data, including how to access, update, or request deletion of your information — along with your rights depending on your location and applicable data protection laws.
              </p>
            </section>

            {/* Data Retention & Security */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Data Retention & Security
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This policy also covers how long we retain your data and the security measures we take to protect it.
              </p>
            </section>
            
          </div>
        </div>
      </div>
    </div>
  );
}
