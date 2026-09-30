'use client';

import Link from 'next/link';
import { Globe, Heart } from 'lucide-react';

import { GohyredLogo } from '@/components/ui/gohyred-logo';

/* ============================================================================
 * Water wave boundary - decorative, pointer-transparent, GPU-friendly.
 * Each layer is an SVG containing two identical copies of a wave path placed
 * side by side inside a 2:1 viewBox; a CSS animation translates the group by
 * -50% (= exactly one wave period) for a seamless infinite horizontal drift.
 * Pure CSS + transform-only. No JS animation loop, no canvas, no layout shifts.
 * ==========================================================================*/

const InstagramIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
    <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
    <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
  </svg>
);

const LinkedinIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
    <rect width="4" height="12" x="2" y="9" />
    <circle cx="4" cy="4" r="2" />
  </svg>
);

const XIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

/* -- Wave path construction ------------------------------------------------ */

const WAVE_PERIOD = 1200; // one horizontal wave period, in viewBox units

/**
 * Tiles a one-period wave path (drawn for x in [0, 1200]) into two side-by-side
 * copies covering the full 2400-unit viewBox. Every layer path below starts
 * and ends at the same y so the tiled copies connect without a seam.
 */
function tiledWavePath(d: string): string {
  const shifted = d.replace(/-?\d+(?:\.\d+)?/g, (num) => String(parseFloat(num) + WAVE_PERIOD));
  return `${d} ${shifted}`;
}

/* Layer paths - each starts and ends at the same y for seamless tiling. */
const LAYER_1_D = tiledWavePath(
  'M0 58 C 150 40 300 76 460 58 C 620 40 760 76 920 58 C 1030 44 1120 44 1200 58'
);
const LAYER_2_D = tiledWavePath(
  'M0 52 C 160 32 320 72 480 52 C 640 32 800 72 960 52 C 1050 38 1130 38 1200 52'
);
const LAYER_3_D = tiledWavePath(
  'M0 44 C 180 26 360 62 540 44 C 720 26 900 62 1080 44 C 1120 38 1160 38 1200 44'
);
const LAYER_4_D = tiledWavePath('M0 66 C 200 54 400 80 600 66 C 800 52 1000 78 1200 66');
const CREST_D = tiledWavePath(
  'M0 46 C 140 30 280 62 420 46 C 560 30 700 62 840 46 C 960 34 1080 34 1200 46'
);

function WaveSvg({ d, showCrest = false }: { d: string; showCrest?: boolean }) {
  return (
    <svg viewBox="0 0 2400 130" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g className="gh-wave__drift">
        <path className="gh-wave__shape" d={d} />
        {showCrest && <path className="gh-wave__crest" d={CREST_D} />}
      </g>
    </svg>
  );
}

/* -- Layered wave composition (back -> front) ------------------------------ */

function WaterWaveBoundary() {
  return (
    <div className="gh-wave-zone" aria-hidden="true">
      {/* 4 - faint distant swell (desktop only, hidden on mobile via CSS) */}
      <div className="gh-wave gh-wave--l4" style={{ '--gh-wave-fill': 'rgba(96, 175, 255, 0.10)' } as React.CSSProperties}>
        <WaveSvg d={LAYER_4_D} />
      </div>
      {/* 3 - deep blue body of water */}
      <div className="gh-wave gh-wave--l3" style={{ '--gh-wave-fill': 'rgba(17, 44, 87, 0.95)' } as React.CSSProperties}>
        <WaveSvg d={LAYER_3_D} />
      </div>
      {/* 2 - medium blue */}
      <div className="gh-wave gh-wave--l2" style={{ '--gh-wave-fill': 'rgba(38, 108, 214, 0.45)' } as React.CSSProperties}>
        <WaveSvg d={LAYER_2_D} />
      </div>
      {/* 1 - soft translucent light-blue, front-most, with bright crest line */}
      <div className="gh-wave gh-wave--l1" style={{ '--gh-wave-fill': 'rgba(120, 180, 250, 0.28)' } as React.CSSProperties}>
        <WaveSvg d={LAYER_1_D} showCrest />
      </div>
    </div>
  );
}

/* -- Footer navigation data (existing routes only, all verified) ----------- */

const footerLinks = {
  Product: [
    { label: 'Find Jobs', href: '/jobs' },
    { label: 'Startup Radar', href: '/startup-radar' },
    { label: 'Resume Tools', href: '/resume' },
    { label: 'AI Matching', href: '/features/ai-resume-optimization' },
  ],
  Company: [
    { label: 'About Us', href: '/about' },
    { label: 'Join Our Team', href: '/join-the-team' },
    { label: 'Pricing', href: '/pricing' },
    { label: 'How It Works', href: '/#how-it-works' },
    { label: 'Contact Us', href: '/contact' },
    { label: 'Blog', href: '/blog' },
  ],
  Legal: [
    { label: 'Privacy Policy', href: '/privacy-policy' },
    { label: 'Terms of Service', href: '/terms-of-service' },
    { label: 'Cookie Policy', href: '/cookie-policy' },
    { label: 'Sitemap', href: '/sitemap.xml' },
  ],
};

/* -- Footer ---------------------------------------------------------------- */

const SOCIAL_LINKS = [
  { label: 'Gohyred on X', href: 'https://x.com/Gohyred', Icon: XIcon },
  { label: 'Gohyred on Instagram', href: 'https://www.instagram.com/gohyred/', Icon: InstagramIcon },
  { label: 'Gohyred on LinkedIn', href: 'https://www.linkedin.com/company/gohyred', Icon: LinkedinIcon },
  { label: 'Join Gohyred WhatsApp Community', href: 'https://chat.whatsapp.com/GEZWatGrzeE6aK31kCJIpk', Icon: WhatsAppIcon },
];

const SOCIAL_ICON_CLASS =
  'gh-social w-9 h-9 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 hover:border-white/25 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 touch-auto';

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="gh-footer relative mt-24">
      <WaterWaveBoundary />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-10 md:gap-8">
          {/* -- Brand -------------------------------------------------- */}
          <div className="lg:col-span-2 lg:pr-8">
            <GohyredLogo href="/" size="md" textColor="text-white" className="mb-4" />
            <p className="text-sm text-slate-300/80 leading-relaxed max-w-xs mb-6">
              Search once. Discover opportunities everywhere.
              <br />
              Find thousands of jobs from leading platforms—all in one place.
            </p>

            {/* Follow us */}
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-[0.14em]">
                Follow us
              </p>
              <div className="flex items-center gap-3">
                {SOCIAL_LINKS.map(({ label, href, Icon }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    title={label}
                    className={SOCIAL_ICON_CLASS}
                  >
                    <Icon className="w-4 h-4" />
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* -- Link columns with subtle vertical dividers ------------- */}
          {Object.entries(footerLinks).map(([category, links], idx) => (
            <nav
              key={category}
              aria-labelledby={`footer-${category.toLowerCase()}-heading`}
              className={idx > 0 ? 'md:border-l md:border-white/10 md:pl-8' : ''}
            >
              <p
                id={`footer-${category.toLowerCase()}-heading`}
                className="text-sm font-semibold mb-4 text-white"
              >
                {category}
              </p>
              <ul className="space-y-3">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-slate-400 hover:text-slate-100 transition-colors duration-200"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        {/* -- Bottom bar ---------------------------------------------- */}
        <div className="mt-12 pt-6 flex flex-col-reverse md:flex-row items-center justify-between gap-6 border-t border-white/10">
          <p className="text-sm text-slate-400 text-center md:text-left">
            © {currentYear} Gohyred. All rights reserved.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 text-sm text-slate-400">
            <span className="flex items-center gap-1.5">
              <Globe className="w-4 h-4" />
              English (US)
            </span>
            <span className="hidden sm:inline" aria-hidden="true">
              •
            </span>
            <span className="flex items-center gap-1.5">
              Built with
              <Heart className="w-3.5 h-3.5 text-rose-400 fill-rose-400" />
              for job seekers everywhere
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
