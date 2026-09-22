'use client';

import Link from 'next/link';
import { Globe, Heart } from 'lucide-react';

import { GohyredLogo } from '@/components/ui/gohyred-logo';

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

const footerLinks = {
  Product: [
    { label: 'Find Jobs', href: '/jobs' },
    { label: 'Startup Radar', href: '/startup-radar' },
    { label: 'Govt Jobs', href: '/govt-jobs' },
    { label: 'Resume Tools', href: '/resume' },
    { label: 'AI Matching', href: '/' },
  ],
  Company: [
    { label: 'About Us', href: '/about' },
    { label: 'Join Our Team', href: '/join-the-team' },
    { label: 'Pricing', href: '/pricing' },
    { label: 'How it Works', href: '/#how-it-works' },
    { label: 'Contact Us', href: '/contact' },
    { label: 'Blog', href: '/blog' },
  ],
  Legal: [
    { label: 'Privacy Policy', href: '/privacy-policy' },
    { label: 'Terms of Service', href: '/terms-of-service' },
    { label: 'Cookie Policy', href: '/cookie-policy' },
  ],
};

export default function Footer() {
  return (
    <footer className="relative z-10 bg-card/30 mt-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-10">
          {/* Brand */}
          <div className="lg:col-span-2">
            <GohyredLogo href="/" size="md" className="mb-4" />
            <p className="text-sm text-muted-foreground leading-relaxed max-w-xs mb-5">
              Search once. Discover opportunities everywhere.<br />
              Find thousands of jobs from leading platforms—all in one place.
            </p>

            {/* Follow us */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Follow us
              </p>
              <div className="flex items-center gap-3">
                <a
                  href="https://x.com/Gohyred"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Gohyred on X"
                  className="w-9 h-9 rounded-xl bg-accent/50 hover:bg-accent text-muted-foreground hover:text-foreground border border-border/50 flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary touch-auto"
                >
                  <XIcon className="w-4 h-4" />
                </a>
                <a
                  href="https://www.instagram.com/gohyred/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Gohyred on Instagram"
                  className="w-9 h-9 rounded-xl bg-accent/50 hover:bg-accent text-muted-foreground hover:text-foreground border border-border/50 flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary touch-auto"
                >
                  <InstagramIcon className="w-4 h-4" />
                </a>
                <a
                  href="https://www.linkedin.com/company/gohyred"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Gohyred on LinkedIn"
                  className="w-9 h-9 rounded-xl bg-accent/50 hover:bg-accent text-muted-foreground hover:text-foreground border border-border/50 flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary touch-auto"
                >
                  <LinkedinIcon className="w-4 h-4" />
                </a>
                <a
                  href="https://chat.whatsapp.com/GEZWatGrzeE6aK31kCJIpk"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Join Gohyred WhatsApp Community"
                  title="Join Gohyred WhatsApp Community"
                  className="w-9 h-9 rounded-xl bg-accent/50 hover:bg-accent text-muted-foreground hover:text-foreground border border-border/50 flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary touch-auto"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                </a>
              </div>
            </div>
          </div>

          {/* Links */}
          {Object.entries(footerLinks).map(([category, links]) => (
            <div key={category}>
              <p className="text-sm font-semibold mb-4 text-foreground">{category}</p>
              <ul className="space-y-3">
                {links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 pt-8 flex flex-col-reverse md:flex-row items-center justify-between gap-6 border-t border-border/10">
          <p className="text-sm text-muted-foreground text-center md:text-left">
            © 2026 Gohyred, All rights reserved.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-muted-foreground" />
              English (US)
            </span>
            <span className="hidden sm:inline">•</span>
            <span className="flex items-center gap-1.5">
              Built with
              <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500 animate-pulse" />
              for job seekers everywhere
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
