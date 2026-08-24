import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Cookie Policy | Gohyred',
  description: 'Cookie Policy for Gohyred.',
};

export default function CookiePolicyPage() {
  return (
    <div className="min-h-screen pt-24 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-3xl p-8 sm:p-12 shadow-sm relative overflow-hidden">
          
          {/* Header */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Cookie </span>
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
                This Cookie Policy explains how Gohyred uses cookies and similar tracking technologies when you visit our website or use our platform. Cookies help us recognize you across sessions, remember your sign-in status and preferences, and understand how you interact with features like job search, resume uploads, and saved listings.
              </p>
            </section>
            
            {/* Types of Cookies We Use */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Types of Cookies We Use
              </h2>
              <ul className="space-y-4">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground font-semibold">Essential cookies</strong> — required for core functionality, such as staying logged in.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground font-semibold">Performance & analytics cookies</strong> — help us understand usage patterns and improve the platform.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground font-semibold">Advertising / third-party cookies</strong> — used, where applicable, in connection with our job aggregation process and integrations.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* Managing Your Cookie Preferences */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Managing Your Cookie Preferences
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This section explains your choices regarding cookies, including how to manage or disable them through your browser settings, and what impact disabling certain cookies may have on your experience using Gohyred.
              </p>
            </section>
            
          </div>
        </div>
      </div>
    </div>
  );
}
