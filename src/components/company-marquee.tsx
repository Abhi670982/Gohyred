'use client';

import { motion } from 'framer-motion';

// slug = confirmed SimpleIcons CDN slug (https://simpleicons.org)
// domain = used as Google favicon fallback when no SVG slug exists
const companies: { name: string; domain: string; slug?: string }[] = [
  { name: 'Google',        domain: 'google.com',        slug: 'google' },
  { name: 'Microsoft',     domain: 'microsoft.com',     slug: 'microsoft' },
  { name: 'Amazon',        domain: 'amazon.com',        slug: 'amazon' },
  { name: 'Meta',          domain: 'meta.com',          slug: 'meta' },
  { name: 'Apple',         domain: 'apple.com',         slug: 'apple' },
  { name: 'NVIDIA',        domain: 'nvidia.com',        slug: 'nvidia' },
  { name: 'Adobe',         domain: 'adobe.com',         slug: 'adobe' },
  { name: 'IBM',           domain: 'ibm.com',           slug: 'ibm' },
  { name: 'Oracle',        domain: 'oracle.com',        slug: 'oracle' },
  { name: 'Cisco',         domain: 'cisco.com',         slug: 'cisco' },
  { name: 'Accenture',     domain: 'accenture.com',     slug: 'accenture' },
  { name: 'Samsung',       domain: 'samsung.com',       slug: 'samsung' },
  { name: 'Infosys',       domain: 'infosys.com',       slug: 'infosys' },
  { name: 'Wipro',         domain: 'wipro.com',         slug: 'wipro' },
  { name: 'Capgemini',     domain: 'capgemini.com',     slug: 'capgemini' },
  { name: 'HCLTech',       domain: 'hcltech.com',       slug: 'hcl' },
  { name: 'TCS',           domain: 'tcs.com',           slug: 'tcs' },
  // Not in SimpleIcons — Google favicon used directly
  { name: 'Deloitte',      domain: 'deloitte.com' },
  { name: 'Cognizant',     domain: 'cognizant.com' },
  { name: 'Tech Mahindra', domain: 'techmahindra.com' },
];

const googleFavicon = (domain: string) =>
  `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;

export function CompanyMarquee() {
  return (
    <div className="w-full overflow-hidden flex flex-col items-center mt-12 mb-8 relative z-20">
      <div className="flex items-center gap-4 mb-8 w-full max-w-md mx-auto opacity-70">
        <div className="h-px bg-gradient-to-r from-transparent to-border/80 flex-1"></div>
        <p className="text-[10px] md:text-xs text-muted-foreground font-bold uppercase tracking-[0.2em] text-center">
          Land Job Offers From
        </p>
        <div className="h-px bg-gradient-to-l from-transparent to-border/80 flex-1"></div>
      </div>

      <div className="w-full max-w-[1200px] mx-auto overflow-hidden relative [mask-image:linear-gradient(to_right,transparent,black_20%,black_80%,transparent)]">
        <motion.div
          animate={{ x: ["0%", "-50%"] }}
          transition={{ duration: 180, ease: "linear", repeat: Infinity }}
          className="flex whitespace-nowrap items-center w-fit"
        >
          {[...companies, ...companies].map((company, i) => (
            <div
              key={i}
              className="flex items-center gap-3 mx-12 transition-all duration-300 opacity-80 hover:opacity-100 hover:scale-105"
            >
              {company.slug ? (
                // SVG from SimpleIcons — invert in dark mode so single-color icons stay visible
                <img
                  src={`https://cdn.simpleicons.org/${company.slug}`}
                  alt={company.name}
                  width={32}
                  height={32}
                  className="w-8 h-8 object-contain dark:invert"
                  onError={(e) => {
                    // SVG failed → fall back to Google favicon
                    (e.currentTarget as HTMLImageElement).src = googleFavicon(company.domain);
                    (e.currentTarget as HTMLImageElement).className =
                      'w-8 h-8 object-contain rounded-sm';
                  }}
                />
              ) : (
                // No SimpleIcons slug → use Google favicon directly
                <img
                  src={googleFavicon(company.domain)}
                  alt={company.name}
                  width={32}
                  height={32}
                  className="w-8 h-8 object-contain rounded-sm"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
              )}
              <span className="text-lg font-semibold tracking-tight dark:text-white text-black">
                {company.name}
              </span>
            </div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}
