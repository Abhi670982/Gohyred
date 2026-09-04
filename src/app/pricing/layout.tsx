import type { Metadata } from 'next';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Pricing — Gohyred | Simple, Transparent Plans',
  description:
    'Choose the plan that fits your job search goals. Start free, upgrade to Pro for 200+ job accesses/day, unlimited searches, unlimited Match My Skills, weekly Resume Analysis and ATS Score.',
  keywords: ['job search pricing', 'resume AI subscription', 'ATS optimization plan', 'Gohyred Pro'],
  openGraph: {
    title: 'Gohyred Pricing — Invest in Your Career Growth',
    description:
      'Free, Pro Monthly, and Pro Yearly plans. Higher daily job limits, unlimited searches, and weekly Resume Analysis & ATS Score for ₹99/month or ₹999/year.',
    type: 'website',
  },
};

export default function PricingLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
