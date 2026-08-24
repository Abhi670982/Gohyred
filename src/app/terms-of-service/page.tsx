import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service | Gohyred',
  description: 'Terms of Service for Gohyred.',
};

export default function TermsOfServicePage() {
  return (
    <div className="min-h-screen pt-24 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-3xl p-8 sm:p-12 shadow-sm relative overflow-hidden">
          
          {/* Header */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Terms of </span>
              Service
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
                These Terms of Service govern your access to and use of Gohyred, including our website, job search tools, AI resume matching features, and subscription plans. By creating an account or using our platform, you agree to these terms.
              </p>
            </section>
            
            {/* Account & Acceptable Use */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Account & Acceptable Use
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This section outlines the rules for account creation and use, acceptable use of the platform, and the responsibilities you take on as a user — including ensuring the accuracy of the resume and profile information you provide.
              </p>
            </section>
            
            {/* Subscription Plans & Billing */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Subscription Plans & Billing
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This section covers our free and paid subscription tiers, including:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Usage limits (job save limits, daily job visit caps, resume analysis allowances on the free plan).
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Billing terms for Pro subscriptions.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    How cancellations are handled.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* Intellectual Property & Liability */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Intellectual Property & Liability
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                These terms address intellectual property rights over the Gohyred platform, and limitations of liability regarding job listings sourced from third-party platforms.
              </p>
            </section>

            {/* Account Suspension & Termination */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Account Suspension & Termination
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                This section outlines the conditions under which accounts may be suspended or terminated.
              </p>
            </section>

            {/* Note */}
            <div className="bg-primary/5 border border-primary/10 rounded-2xl p-5 text-sm text-muted-foreground leading-relaxed">
              <strong className="text-foreground font-semibold">Note:</strong> We recommend reviewing this section fully, as it forms the legal agreement between you and Gohyred.
            </div>
            
          </div>
        </div>
      </div>
    </div>
  );
}
