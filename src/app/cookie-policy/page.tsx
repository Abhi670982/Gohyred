import { Metadata } from 'next';
import Link from 'next/link';
import { Cookie, ShieldCheck, BarChart3, Sliders, ExternalLink, Mail, CheckCircle2 } from 'lucide-react';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Cookie Policy | Gohyred',
  description: 'Learn how Gohyred uses cookies and tracking technologies to enhance your experience, ensure security, and understand site usage.',
};

export default function CookiePolicyPage() {
  const currentDate = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen pt-6 sm:pt-8 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-3.5 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-2xl sm:rounded-3xl p-5 sm:p-8 md:p-12 shadow-sm relative overflow-hidden">
          
          {/* Decorative background glow */}
          <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 -ml-16 -mb-16 w-64 h-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

          {/* Header */}
          <div className="text-center mb-8 sm:mb-12 relative z-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-4">
              <Cookie className="w-3.5 h-3.5" />
              <span>Tracking Technologies & Preferences</span>
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Cookie </span>
              Policy
            </h1>
            <p className="text-muted-foreground text-sm font-medium">Last Updated: {currentDate}</p>
          </div>

          <div className="space-y-8 sm:space-y-10 relative z-10">
            
            {/* Introduction */}
            <section className="space-y-4">
              <p className="text-muted-foreground leading-relaxed">
                This Cookie Policy explains how Gohyred uses cookies and similar tracking technologies on{' '}
                <Link href="/" className="text-primary hover:underline font-medium">
                  gohyred.com
                </Link>{' '}
                and related applications, and how you can control them. It should be read alongside our{' '}
                <Link href="/privacy-policy" className="text-primary hover:underline font-medium">
                  Privacy Policy
                </Link>
                .
              </p>
            </section>

            {/* 1. What Are Cookies? */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                1. What Are Cookies?
              </h2>
              <div className="p-5 rounded-2xl bg-muted/40 border border-border/60">
                <p className="text-muted-foreground leading-relaxed">
                  Cookies are small text files placed on your device when you visit a website. They help the website function properly, remember your preferences, and provide information about how the site is used. We also use similar technologies such as local storage and pixels, which we refer to collectively as &quot;cookies&quot; in this policy.
                </p>
              </div>
            </section>

            {/* 2. Types of Cookies We Use */}
            <section className="space-y-6">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                2. Types of Cookies We Use
              </h2>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* a) Strictly Necessary Cookies */}
                <div className="p-5 rounded-2xl border border-border/70 bg-card/60 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <h3 className="font-semibold text-foreground text-base">
                        a) Strictly Necessary Cookies
                      </h3>
                    </div>
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                      Required
                    </span>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Required for the Service to function — e.g., keeping you logged in, maintaining session security, remembering items in your dashboard, and enabling core features like job search and applying. These cannot be disabled, as the Service will not work properly without them.
                    </p>
                  </div>
                </div>

                {/* b) Performance and Analytics Cookies */}
                <div className="p-5 rounded-2xl border border-border/70 bg-card/60 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                        <BarChart3 className="w-4 h-4" />
                      </div>
                      <h3 className="font-semibold text-foreground text-base">
                        b) Performance & Analytics Cookies
                      </h3>
                    </div>
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full">
                      Analytics
                    </span>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Help us understand how visitors use Gohyred — pages viewed, jobs clicked, time spent, and navigation patterns — so we can improve site performance and features. These may be set by us or third-party analytics providers (e.g., Google Analytics).
                    </p>
                  </div>
                </div>

                {/* c) Functionality Cookies */}
                <div className="p-5 rounded-2xl border border-border/70 bg-card/60 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        <Sliders className="w-4 h-4" />
                      </div>
                      <h3 className="font-semibold text-foreground text-base">
                        c) Functionality Cookies & Storage
                      </h3>
                    </div>
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full">
                      Preferences
                    </span>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Remember your preferences (such as saved filters, job location choices, Startup Radar view mode preference between map and grid, dismissed announcement banners, or display settings) to give you a seamless experience across sessions.
                    </p>
                  </div>
                </div>

                {/* d) Advertising and Third-Party Cookies */}
                <div className="p-5 rounded-2xl border border-border/70 bg-card/60 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
                        <ExternalLink className="w-4 h-4" />
                      </div>
                      <h3 className="font-semibold text-foreground text-base">
                        d) Third-Party Integrations & Map Tiles
                      </h3>
                    </div>
                    <span className="inline-block text-[11px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded-full">
                      Integrations
                    </span>
                    <p className="text-sm text-muted-foreground leading-relaxed pt-1">
                      Loaded by third-party services such as open geospatial map tile providers (OpenStreetMap / Leaflet) and geocoding services (Photon / Nominatim) to render the interactive Startup Radar map, or by external platforms when accessing direct career portals.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Why We Use Cookies */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                3. Why We Use Cookies
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We use cookies to:
              </p>
              <ul className="space-y-3 pt-1">
                {[
                  'Keep you signed in and secure your account;',
                  'Remember your job search preferences and saved listings;',
                  'Understand how users interact with our AI matching, resume parser, and ATS tools so we can improve them;',
                  'Measure the performance of the Service and diagnose technical issues;',
                  'Support payment processing for Gohyred Pro subscriptions;',
                  'Where applicable, measure the effectiveness of promotional campaigns.',
                ].map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 text-muted-foreground">
                    <CheckCircle2 className="w-4 h-4 text-primary/80 mt-1 shrink-0" />
                    <span className="leading-relaxed">{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* 4. Third-Party Cookies */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                4. Third-Party Cookies
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Some cookies are placed by third parties we work with, including:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Analytics providers</strong> (e.g., Google Analytics) — to understand usage patterns;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Payment processors</strong> — to securely process Gohyred Pro subscription payments;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Embedded job platform widgets</strong> — where listings are displayed from sources like LinkedIn, Indeed, or Naukri, those platforms may set their own cookies subject to their respective privacy and cookie policies.
                  </span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed pt-1 text-sm bg-muted/30 p-4 rounded-xl border border-border/50">
                We do not control these third-party cookies directly; please refer to each provider&apos;s own policy for details.
              </p>
            </section>

            {/* 5. Managing Your Cookie Preferences */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                5. Managing Your Cookie Preferences
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                You have several ways to control cookies:
              </p>
              <ul className="space-y-4">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Cookie banner</strong> – On your first visit, you can accept or customize cookie categories (excluding strictly necessary cookies) via our cookie consent banner.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Browser settings</strong> – Most browsers let you block or delete cookies through their settings menu. Note that blocking strictly necessary cookies may prevent parts of the Service (such as login or job applications) from working correctly.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Opt-out tools</strong> – For analytics cookies, you may use provider-specific opt-outs (such as the{' '}
                    <a
                      href="https://tools.google.com/dlpage/gaoptout"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline font-medium"
                    >
                      Google Analytics Opt-out Browser Add-on
                    </a>
                    ).
                  </span>
                </li>
              </ul>
            </section>

            {/* 6. Changes to This Policy */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                6. Changes to This Policy
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We may update this Cookie Policy from time to time to reflect changes in the technologies we use or legal requirements. We will update the &quot;Last Updated&quot; date above when changes are made. Continued use of the Service after changes take effect constitutes acceptance of the revised policy.
              </p>
            </section>

            {/* 7. Contact Us */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                7. Contact Us
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                If you have questions about our use of cookies, contact us:
              </p>
              <div className="p-4 sm:p-6 rounded-2xl bg-card border border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
                <div className="flex items-start sm:items-center gap-3.5">
                  <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0 mt-0.5 sm:mt-0">
                    <Mail className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Have questions regarding cookies or data?</p>
                    <p className="text-xs text-muted-foreground mt-0.5">Submit an inquiry directly through our contact portal.</p>
                  </div>
                </div>
                <Link
                  href="/contact"
                  className="w-full sm:w-auto inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors shadow-sm shrink-0"
                >
                  Contact Us
                </Link>
              </div>
            </section>

          </div>
        </div>
      </div>
    </div>
  );
}
