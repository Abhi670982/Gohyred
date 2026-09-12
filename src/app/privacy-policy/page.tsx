import { Metadata } from 'next';
import Link from 'next/link';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Privacy Policy | Gohyred',
  description: 'Privacy Policy for Gohyred - learn how we collect, use, and protect your personal data.',
};

export default function PrivacyPolicyPage() {
  const currentDate = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen pt-8 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-3xl p-8 sm:p-12 shadow-sm relative overflow-hidden">
          
          {/* Header */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Privacy </span>
              Policy
            </h1>
            <p className="text-muted-foreground text-sm font-medium">Last Updated: {currentDate}</p>
          </div>
          
          <div className="space-y-10">
            
            {/* Introduction / Overview */}
            <section className="space-y-4">
              <p className="text-muted-foreground leading-relaxed">
                Gohyred respects your privacy. This Privacy Policy explains what personal data we collect through gohyred.com and related apps, why we collect it, how we use and protect it, and the choices you have.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                By using the Service, you agree to the collection and use of information as described here. If you do not agree, please do not use the Service.
              </p>
            </section>
            
            {/* 1. Information We Collect */}
            <section className="space-y-6">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                1. Information We Collect
              </h2>

              {/* a) Information you provide directly */}
              <div className="space-y-3">
                <h3 className="text-base md:text-lg font-semibold text-foreground">
                  a) Information you provide directly:
                </h3>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Account details</strong> – name, email address, mobile number, password (encrypted).
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Resume and profile data</strong> – the resume/CV file you upload, and any details it contains (education, work history, skills, certifications, contact details).
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Job preferences</strong> – desired roles, locations, salary expectations, industries, and other filters you set.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Payment information</strong> – if you subscribe to Gohyred Pro, billing name and transaction details are collected; full card/UPI details are handled directly by our payment processor and are not stored on our servers.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Communications</strong> – messages you send via our contact form or support channels.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Startup Radar submissions</strong> – company name, website domain, careers portal URL, headquarters/office address, funding stage, hiring status, and submitter contact information provided when submitting a startup or suggesting a new city for the Startup Radar directory.
                    </span>
                  </li>
                </ul>
              </div>

              {/* b) Information collected automatically */}
              <div className="space-y-3">
                <h3 className="text-base md:text-lg font-semibold text-foreground">
                  b) Information collected automatically:
                </h3>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Usage data</strong> – pages viewed, jobs clicked or saved, search queries, session duration, features used, and general navigation patterns.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Map interactions and regional filters</strong> – selected tech hubs (e.g. Gurugram, Noida, South Delhi), map viewport/zoom states, and view preferences used while browsing the Startup Radar map. We do not continuously track your device’s precise background GPS location without your consent.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Device and log data</strong> – IP address, browser type, operating system, device identifiers, referring URLs, and timestamps.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Cookies and similar technologies</strong> – as described in our <Link href="/cookie-policy" className="text-primary hover:underline font-medium">Cookie Policy</Link>.
                    </span>
                  </li>
                </ul>
              </div>

              {/* c) Information generated by our AI features */}
              <div className="space-y-3">
                <h3 className="text-base md:text-lg font-semibold text-foreground">
                  c) Information generated by our AI features:
                </h3>
                <ul className="space-y-3">
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Parsed resume data</strong> – structured skills, experience, and qualifications extracted from your uploaded resume by our AI parser.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 text-muted-foreground">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                    <span className="leading-relaxed">
                      <strong className="text-foreground">Match scores and ATS suggestions</strong> – outputs generated when our AI compares your profile against job listings or evaluates ATS compatibility.
                    </span>
                  </li>
                </ul>
              </div>

              {/* d) Information from third parties */}
              <div className="space-y-3">
                <h3 className="text-base md:text-lg font-semibold text-foreground">
                  d) Information from third parties:
                </h3>
                <p className="text-muted-foreground leading-relaxed">
                  If job listings are aggregated from third-party sources (e.g., LinkedIn, Indeed, Naukri, Internshala), we may receive listing metadata but not your personal data from those platforms unless you separately connect an account.
                </p>
              </div>
            </section>
            
            {/* 2. How We Use Your Information */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                2. How We Use Your Information
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We use collected data to:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Create and manage your account;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Parse your resume and generate AI-powered job matches and skill scores;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Display relevant job listings and personalize your dashboard;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Verify, moderate, and publish startup profiles, tech hubs, and active hiring status on Startup Radar;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Provide ATS resume optimization suggestions;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Process subscription payments and manage billing for Gohyred Pro;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Send service-related communications (account notices, job alerts, billing receipts) and, where you&apos;ve opted in, promotional updates;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Monitor, maintain, and improve the performance, security, and functionality of the Service;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Detect, prevent, and address fraud, abuse, or violations of our <Link href="/terms-of-service" className="text-primary hover:underline font-medium">Terms of Service</Link>;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Comply with legal obligations.</span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed pt-2">
                We do not use your resume content to train third-party AI models beyond what is necessary to provide the parsing/matching feature to you, and we do not sell your resume or personal data to data brokers.
              </p>
            </section>
            
            {/* 3. How We Share Your Information */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                3. How We Share Your Information
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We share personal data only in the following circumstances:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Service providers</strong> – trusted vendors who help us operate the Service (e.g., cloud hosting, payment processors, analytics providers, customer support tools), bound by confidentiality and data protection obligations.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Job applications you initiate</strong> – if you apply to a listing through Gohyred, the relevant details you choose to submit (e.g., resume, contact info) are shared with the employer or the third-party platform hosting that listing, in accordance with their own privacy practices.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Public Startup Radar directory</strong> – verified business information (such as company name, official website, public career page link, funding stage, and office location) submitted to Startup Radar is made publicly visible on the interactive map to help job seekers discover local opportunities. Submitter personal email addresses are kept confidential and used solely for administrative verification.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Legal requirements</strong> – where required to comply with applicable law, regulation, legal process, or governmental request, or to protect the rights, property, or safety of Gohyred, our users, or the public.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Business transfers</strong> – in connection with a merger, acquisition, financing, or sale of assets, personal data may be transferred as part of that transaction, subject to standard confidentiality protections.
                  </span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed pt-2">
                We do not sell your personal data to third parties for their own marketing purposes.
              </p>
            </section>

            {/* 4. Cookies and Tracking */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                4. Cookies and Tracking
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We use cookies and similar technologies to operate and improve the Service. Details on the types of cookies used, their purposes, and how to manage your preferences are set out in our <Link href="/cookie-policy" className="text-primary hover:underline font-medium">Cookie Policy</Link>.
              </p>
            </section>

            {/* 5. Data Retention */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                5. Data Retention
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Account and profile data is retained while your account remains active.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Resume files are retained until you delete them from your profile or close your account, whichever occurs first.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    If you delete your account, we will delete or anonymize your personal data within 30 days, except where retention is required for legal, tax, billing, or dispute-resolution purposes.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Aggregated or anonymized usage data (which cannot identify you) may be retained indefinitely for analytics purposes.
                  </span>
                </li>
              </ul>
            </section>

            {/* 6. Your Rights and Choices */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                6. Your Rights and Choices
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Depending on your location, you may have the right to:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Access the personal data we hold about you;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Correct inaccurate or incomplete data;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Request deletion of your account and associated data;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Withdraw consent for optional communications or processing at any time;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Request a copy of your data in a portable format;</span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">Object to or restrict certain processing.</span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed pt-2">
                You can update your profile, resume, and preferences directly from your account settings, or exercise the above rights by contacting us via{' '}
                <Link href="/contact" className="text-primary hover:underline font-medium">
                  Contact Us
                </Link>
                . We will respond within a reasonable timeframe as required by applicable law.
              </p>
            </section>

            {/* 7. Data Security */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                7. Data Security
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We implement reasonable technical and organizational measures — including encryption in transit, access controls, and secure hosting — to protect your data against unauthorized access, alteration, disclosure, or destruction. However, no method of transmission or storage is 100% secure, and we cannot guarantee absolute security.
              </p>
            </section>

            {/* 8. Children's Privacy */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                8. Children&apos;s Privacy
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                The Service is not intended for children under 13. Users under 18 must have parental or guardian awareness and consent, as described in our <Link href="/terms-of-service" className="text-primary hover:underline font-medium">Terms of Service</Link>. If we learn that we have inadvertently collected personal data from a child under 13 without appropriate consent, we will take steps to delete it.
              </p>
            </section>

            {/* 9. International Data Transfers */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                9. International Data Transfers
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                If you access the Service from outside the country where our servers are located, your data may be transferred to, stored, and processed in a different jurisdiction. We take reasonable steps to ensure such transfers comply with applicable data protection laws.
              </p>
            </section>

            {/* 10. Third-Party Links */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                10. Third-Party Links
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                The Service may link to third-party websites and job platforms (e.g., LinkedIn, Indeed). This Privacy Policy does not apply to those third-party sites; please review their privacy policies separately, as we are not responsible for their practices.
              </p>
            </section>

            {/* 11. Changes to This Policy */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                11. Changes to This Policy
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We may update this Privacy Policy periodically to reflect changes in our practices or legal requirements. We will revise the &quot;Last Updated&quot; date above and, for material changes, provide reasonable notice via the Service or email. Continued use of the Service after changes take effect constitutes acceptance of the revised policy.
              </p>
            </section>

            {/* 12. Contact Us */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                12. Contact Us
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                For questions, concerns, or requests regarding this Privacy Policy or your personal data, please reach out through{' '}
                <Link href="/contact" className="text-primary hover:underline font-medium">
                  Contact Us
                </Link>
                .
              </p>
            </section>
            
          </div>
        </div>
      </div>
    </div>
  );
}
