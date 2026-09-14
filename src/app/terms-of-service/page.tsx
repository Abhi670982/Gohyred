import { Metadata } from 'next';
import Link from 'next/link';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Terms of Service | Gohyred',
  description: 'Terms of Service for Gohyred.',
};

export default function TermsOfServicePage() {
  const currentDate = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });

  return (
    <div className="min-h-screen pt-8 pb-16 bg-background">
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-card border border-border/80 dark:border-border/50 rounded-3xl p-8 sm:p-12 shadow-sm relative overflow-hidden">
          
          {/* Header */}
          <div className="text-center mb-12">
            <h1 className="text-4xl md:text-5xl font-extrabold mb-3 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="gradient-brand-text">Terms of </span>
              Service
            </h1>
            <p className="text-muted-foreground text-sm font-medium">Last Updated: {currentDate}</p>
          </div>
          
          <div className="space-y-10">
            
            {/* 1. Agreement to These Terms */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                1. Agreement to These Terms
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                These Terms of Service represent a legal agreement between you and Gohyred. They outline the rules and guidelines for using our website (gohyred.com) and all related services, features, and applications.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                By creating an account, accessing, or using the Service, you agree to be bound by these Terms and our <Link href="/privacy-policy" className="text-primary hover:underline font-medium">Privacy Policy</Link>. If you do not agree, please do not use the Service.
              </p>
            </section>
            
            {/* 2. About Gohyred */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                2. About Gohyred
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Gohyred is an AI-powered career platform that helps job seekers find relevant opportunities. The Service includes:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Multi-Source Job Aggregator</strong> – surfaces job listings sourced in real time from third-party platforms including LinkedIn, Indeed, Internshala, Wellfound, Naukri, Foundit, Glassdoor, and company career pages.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">AI Resume Parser</strong> – extracts skills, experience, and project details from a resume you upload to build your profile.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">AI Skill Match Engine</strong> – compares your profile against job listings to generate compatibility scores.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">ATS Resume Optimization</strong> – provides AI-generated suggestions intended to improve resume compatibility with Applicant Tracking Systems.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Visited Jobs Tracking & Dashboard Analytics</strong> – maintains a private history of jobs you view or save and visualizes your activity.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Startup Radar (Ecosystem Map & Directory)</strong> – an interactive geospatial discovery and directory tool allowing users to explore high-growth startups, corporate zones/tech parks, funding stages, and direct hiring openings across regional hubs.
                  </span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed mt-4">
                Gohyred is a discovery and productivity tool. We are not a recruitment agency, staffing firm, or employer, and we do not guarantee that use of the Service will result in a job offer, interview, or any specific employment outcome.
              </p>
            </section>
            
            {/* 3. Eligibility */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                3. Eligibility
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Anyone may browse publicly available job listings on Gohyred without creating an account. We welcome students and early-career applicants of all backgrounds, including those seeking internships, apprenticeships, or entry-level roles suited to their skills.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                To create an account or use account-based features (such as AI resume parsing, skill matching, saved jobs, or Gohyred Pro), you must:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Be at least 13 years old;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    If you are under 18, have the knowledge and consent of a parent or legal guardian to use the Service and to apply to any job listing;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Not be barred from using the Service under applicable law.
                  </span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed mt-4">
                Gohyred does not independently verify age. By creating an account, you represent that you meet the above requirements, and if you are a minor, that a parent or guardian is aware of and consents to your use of the Service. We are not responsible for verifying the legal working age required by a specific employer or job listing — that determination is between you, your guardian (if applicable), and the employer.
              </p>
            </section>
            
            {/* 4. User Accounts and Account Security */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                4. User Accounts and Account Security
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You must provide accurate, current, and complete information when creating an account and keep it updated.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You are responsible for maintaining the confidentiality of your login credentials and for all activity that occurs under your account.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Notify us immediately via our <Link href="/contact" className="text-primary hover:underline font-medium">Contact Us</Link> if you suspect unauthorized access to your account.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You may not create an account on behalf of someone else without authorization, or maintain more than one account for abusive or fraudulent purposes.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We are not liable for any loss arising from your failure to safeguard your account credentials.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 5. Acceptable Use */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                5. Acceptable Use
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                You agree not to:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Use the Service for any unlawful purpose or in violation of any applicable law or regulation;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Upload a resume, profile information, or content that is false, misleading, infringing, or belongs to someone else without authorization;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Scrape, crawl, reverse-engineer, or use automated means (bots, scripts) to access, extract, or reproduce content or job listings from the Service, except through interfaces we explicitly provide;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Attempt to bypass usage limits (e.g., daily job-view caps, resume upload limits) associated with your plan;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Interfere with or disrupt the integrity or performance of the Service, including introducing malware or attempting unauthorized access to our systems;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Use the Service to spam, harass, or send unsolicited communications to employers, other users, or third parties;
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Misrepresent your identity, qualifications, or affiliation with any employer or organization.
                  </span>
                </li>
              </ul>
              <p className="text-muted-foreground leading-relaxed mt-4">
                We reserve the right to investigate suspected violations and take appropriate action, including suspension or termination of your account under Section 14.
              </p>
            </section>
            
            {/* 6. Job Listings and Third-Party Content */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                6. Job Listings and Third-Party Content
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Job listings displayed on Gohyred are aggregated from third-party sources (including LinkedIn, Indeed, Internshala, Wellfound, Naukri, Foundit, Glassdoor, and employer career pages) and, where applicable, submitted directly by employers.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We do not create, verify, endorse, or guarantee the accuracy, completeness, or legitimacy of any job listing. Listings may be outdated, filled, or removed by the source platform without our knowledge.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Any application, interview, offer, or employment relationship arising from a listing is strictly between you and the relevant employer or third-party platform. Gohyred is not a party to that relationship and bears no responsibility for its outcome.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You are solely responsible for exercising diligence — including verifying legitimacy and avoiding potential job scams — before sharing personal information or applying through any listing.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong className="text-foreground">Startup Radar Submissions & Accuracy:</strong> When you submit a startup, office address, careers URL, or city suggestion to Startup Radar, you warrant that the provided details are truthful, authentic, and authorized. Gohyred reserves full editorial discretion to verify, approve, edit, re-classify, or remove any startup listing, geocoding coordinate, or advertisement without prior notice. Inclusion on the Startup Radar map does not constitute an endorsement, warranty, or investment recommendation by Gohyred.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    If you become aware of a fraudulent, inaccurate, or abusive listing, please report it via our <Link href="/contact" className="text-primary hover:underline font-medium">Contact Us</Link> page.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 7. External Links and Third-Party Services */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                7. External Links and Third-Party Services
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                The Service may contain links to third-party websites, platforms, or services (e.g., LinkedIn, Indeed, payment processors) that are not owned or controlled by Gohyred. We are not responsible for the content, privacy practices, availability, or terms of any third-party site. Accessing a third-party link is at your own risk and subject to that third party's own terms and privacy policy.
              </p>
            </section>
            
            {/* 8. Gohyred Pro and Paid Services */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                8. Gohyred Pro and Paid Services
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Gohyred offers optional paid tiers ("Gohyred Pro") that expand on the Free plan, including higher daily job-access limits, unlimited job searches and skill matching, additional resume uploads, and access to weekly Resume Analysis and ATS Score features. Current plan features and limits are described on our <Link href="/pricing" className="text-primary hover:underline font-medium">Pricing page</Link> and may be updated from time to time as described in Section 13.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Features, quotas (such as daily job views, resume uploads, or weekly analyses), and pricing are subject to change; we will make reasonable efforts to notify active subscribers of material changes affecting their plan.
              </p>
            </section>
            
            {/* 9. Subscriptions, Billing and Payments */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                9. Subscriptions, Billing and Payments
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Gohyred Pro is offered on a Monthly or Yearly subscription basis, billed in advance at the rate displayed at checkout (currently ₹99/month or ₹999/year, with USD pricing available for applicable regions).
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    By subscribing, you authorize us (or our third-party payment processor) to charge your chosen payment method on a recurring basis until you cancel.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Subscriptions automatically renew at the end of each billing cycle unless cancelled before the renewal date.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Prices are subject to change; we will provide reasonable advance notice before any price change takes effect for existing subscribers.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Payments are processed securely by third-party payment providers. Gohyred does not store your full payment card details.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You are responsible for any taxes applicable to your subscription, except where we are required by law to collect them.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 10. Cancellation and Refunds */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                10. Cancellation and Refunds
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You may cancel your Gohyred Pro subscription at any time from your billing dashboard. Cancellation stops future renewals; you will retain Pro access until the end of the current paid billing period.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Except where required by applicable law, payments are generally non-refundable, including for partial billing periods or unused features.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    If you believe you were charged in error, contact us via our <Link href="/contact" className="text-primary hover:underline font-medium">Contact Us</Link> within 30 days of the charge, and we will review the matter in good faith.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We reserve the right to offer refunds or credits at our discretion, on a case-by-case basis, without obligating us to do so in other cases.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 11. Promotions, Discounts and Special Offers */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                11. Promotions, Discounts and Special Offers
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                From time to time, Gohyred may offer promotional pricing, discount codes, free trials, or referral incentives. Such offers are subject to their own specific terms (including eligibility, duration, and expiration), which will be disclosed at the time of the offer and take precedence over conflicting general terms in this section. We reserve the right to modify, suspend, or terminate any promotion at any time, and to disqualify users suspected of abusing promotional offers.
              </p>
            </section>
            
            {/* 12. Intellectual Property */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                12. Intellectual Property
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    The Service, including its design, software, AI models, logos, trademarks, and original content (excluding third-party job listings and user-submitted content), is owned by Gohyred or its licensors and protected by intellectual property laws.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We grant you a limited, non-exclusive, non-transferable, revocable license to access and use the Service for your personal, non-commercial job-search purposes, subject to these Terms.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    <strong>Your content:</strong> You retain ownership of the resume and profile information you upload. By uploading it, you grant Gohyred a limited license to process, analyze, and store that content solely to provide and improve the Service (e.g., parsing, matching, ATS scoring).
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You may not copy, modify, distribute, sell, or lease any part of the Service, or reverse-engineer any underlying software or AI models, except as permitted by law.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    All third-party trademarks (including employer and job-board names referenced on the Service) belong to their respective owners and are used for identification purposes only.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 13. Service Availability and Modifications */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                13. Service Availability and Modifications
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We aim to keep the Service available but do not guarantee uninterrupted, error-free, or continuous operation. The Service may be unavailable due to maintenance, technical issues, or factors affecting third-party job sources beyond our control.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We reserve the right to modify, suspend, or discontinue any part of the Service (including specific features, quotas, or plans) at any time, with or without notice, and without liability to you.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We may update these Terms as described in Section 18.
                  </span>
                </li>
              </ul>
            </section>
            
            {/* 14. Account Suspension and Termination */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                14. Account Suspension and Termination
              </h2>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We may suspend or terminate your account, with or without notice, if we reasonably believe you have violated these Terms, engaged in fraudulent or abusive behavior, or posed a risk to the Service, other users, or third parties.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    You may delete your account at any time through your account settings or by contacting us.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Upon termination, your right to use the Service ceases immediately. Provisions that by their nature should survive termination (including Sections 12, 15, 16, 17, and 19) will continue to apply.
                  </span>
                </li>
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    We are not liable for any loss of data, saved jobs, or profile information resulting from account suspension or termination, though we will handle any personal data in accordance with our Privacy Policy.
                  </span>
                </li>
              </ul>
            </section>

            {/* 15. Disclaimers */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                15. Disclaimers
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                The Service is provided on an "as is" and "as available" basis, without warranties of any kind, whether express or implied, including warranties of merchantability, fitness for a particular purpose, non-infringement, or accuracy.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Gohyred does not warrant that: (a) job listings, AI matches, or ATS scores are accurate, complete, or current; (b) the Service will meet your requirements or result in employment; (c) the Service will be uninterrupted, secure, or error-free; or (d) any errors will be corrected. AI-generated outputs (matching scores, ATS suggestions, resume parsing) are provided for informational and productivity purposes only and should not be treated as professional career, legal, or employment advice.
              </p>
            </section>

            {/* 16. Limitation of Liability */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                16. Limitation of Liability
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                To the maximum extent permitted by applicable law, Gohyred and its officers, employees, and affiliates will not be liable for any indirect, incidental, special, consequential, exemplary, or punitive damages, including loss of profits, data, employment opportunities, or goodwill, arising from or related to your use of (or inability to use) the Service — even if advised of the possibility of such damages.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                To the extent liability cannot be excluded, our total aggregate liability to you for any claim arising from these Terms or the Service shall not exceed the greater of (a) the amount you paid to Gohyred in the twelve (12) months preceding the claim, or (b) INR 1,000.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Nothing in these Terms limits liability that cannot be excluded or limited under applicable law.
              </p>
            </section>

            {/* 17. Indemnification */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                17. Indemnification
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                You agree to indemnify, defend, and hold harmless Gohyred and its officers, employees, and affiliates from any claims, damages, losses, liabilities, and expenses (including reasonable legal fees) arising out of or related to: (a) your use or misuse of the Service; (b) your violation of these Terms; (c) content you upload or submit; or (d) your violation of any applicable law or third-party right.
              </p>
            </section>

            {/* 18. Changes to These Terms */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                18. Changes to These Terms
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                We may update these Terms from time to time to reflect changes in our Service, legal requirements, or business practices. We will update the "Last Updated" date above and, for material changes, provide reasonable notice (such as an in-app notification or email to registered users). Your continued use of the Service after changes take effect constitutes acceptance of the revised Terms. If you do not agree, you must stop using the Service.
              </p>
            </section>

            {/* 19. Governing Law and Dispute Resolution */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                19. Governing Law and Dispute Resolution
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                These Terms are governed by and construed in accordance with the laws of India, without regard to conflict-of-law principles.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Any dispute arising out of or relating to these Terms or the Service shall first be attempted to be resolved informally by contacting us via our <Link href="/contact" className="text-primary hover:underline font-medium">Contact Us</Link>. If unresolved within 30 days, the dispute shall be subject to the exclusive jurisdiction of the courts located in New Delhi, India, and both parties consent to that jurisdiction.
              </p>
            </section>

            {/* 20. Contact Us */}
            <section className="space-y-4">
              <h2 className="text-xl md:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                20. Contact Us
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                If you have questions about these Terms, please contact us:
              </p>
              <ul className="space-y-3">
                <li className="flex items-start gap-3 text-muted-foreground">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary/70 mt-2.5 shrink-0" />
                  <span className="leading-relaxed">
                    Via our contact form: <Link href="/contact" className="text-primary hover:underline font-medium">gohyred.com/contact</Link>
                  </span>
                </li>
              </ul>
            </section>
            
          </div>
        </div>
      </div>
    </div>
  );
}
