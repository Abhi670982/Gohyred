'use client';

import { motion } from 'framer-motion';
import Image from 'next/image';

const companies = [
  { name: 'Accenture', domain: 'accenture.com', color: '#A100FF', logoUrl: '/logos/accenture.svg' },
  { name: 'IBM', domain: 'ibm.com', color: '#054ADA', logoUrl: '/logos/ibm.svg' },
  { name: 'Cisco', domain: 'cisco.com', color: '#00BCEB', logoUrl: '/logos/cisco.com.png' },
  { name: 'Deloitte', domain: 'deloitte.com', color: '#86BC25', logoUrl: '/logos/deloitte.svg' },
  { name: 'Google', domain: 'google.com', color: '#4285F4', logoUrl: '/logos/google.com.png' },
  { name: 'Microsoft', domain: 'microsoft.com', color: '#00A4EF', logoUrl: '/logos/microsoft.com.png' },
  { name: 'Amazon', domain: 'amazon.com', color: '#FF9900', logoUrl: '/logos/amazon.com.png' },
  { name: 'NVIDIA', domain: 'nvidia.com', color: '#76B900', logoUrl: '/logos/nvidia.com.png' },
  { name: 'Apple', domain: 'apple.com', color: '#A2AAAD', logoUrl: '/logos/apple.com.png' },
  { name: 'Meta', domain: 'meta.com', color: '#0082FB', logoUrl: '/logos/meta.com.png' },
  { name: 'Adobe', domain: 'adobe.com', color: '#FF0000', logoUrl: '/logos/adobe.com.png' },
  { name: 'Oracle', domain: 'oracle.com', color: '#C74634', logoUrl: '/logos/oracle.com.png' },
  { name: 'TCS', domain: 'tcs.com', color: '#E31837', logoUrl: '/logos/tcs.com.png' },
  { name: 'Infosys', domain: 'infosys.com', color: '#007CC3', logoUrl: '/logos/infosys.com.png' },
  { name: 'HCLTech', domain: 'hcltech.com', color: '#0064C8', logoUrl: '/logos/hcltech.com.png' },
  { name: 'Wipro', domain: 'wipro.com', color: '#00A2E8', logoUrl: '/logos/wipro.com.png' },
  { name: 'Tech Mahindra', domain: 'techmahindra.com', color: '#E4223A', logoUrl: '/logos/techmahindra.com.png' },
  { name: 'LTIMindtree', domain: 'ltimindtree.com', color: '#0A73B6', logoUrl: '/logos/ltimindtree.svg' },
  { name: 'Cognizant', domain: 'cognizant.com', color: '#000048', logoUrl: '/logos/cognizant.com.png' },
  { name: 'Capgemini', domain: 'capgemini.com', color: '#0070AD', logoUrl: '/logos/capgemini.com.png' },
];

export function CompanyMarquee() {
  return (
    <div className="w-full overflow-hidden flex flex-col items-center mt-12 mb-8 relative z-20">
      <div className="flex items-center gap-4 mb-8 w-full max-w-md mx-auto opacity-75">
        <div className="h-px bg-gradient-to-r from-transparent to-border/80 flex-1"></div>
        <p className="text-[10px] md:text-xs text-muted-foreground font-bold uppercase tracking-[0.2em] text-center font-display">
          Land Job Offers From
        </p>
        <div className="h-px bg-gradient-to-l from-transparent to-border/80 flex-1"></div>
      </div>
      <div className="w-full max-w-[1200px] mx-auto overflow-hidden relative [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
        <motion.div
          animate={{ x: ["0%", "-50%"] }}
          transition={{
            duration: 180,
            ease: "linear",
            repeat: Infinity,
          }}
          className="flex whitespace-nowrap items-center w-fit"
        >
          {/* Double the array for seamless infinite scrolling */}
          {[...companies, ...companies].map((company, i) => (
            <div
              key={i}
              className="flex items-center gap-2.5 sm:gap-3 mx-8 sm:mx-12 transition-all duration-300 hover:scale-105"
            >
              <Image
                src={company.logoUrl || `/logos/${company.domain}.png`}
                alt={company.name}
                width={32}
                height={32}
                className="w-7 h-7 sm:w-8 sm:h-8 object-contain shrink-0"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = `https://www.google.com/s2/favicons?domain=${company.domain}&sz=128`;
                }}
              />
              <span className="text-base sm:text-lg font-semibold tracking-tight text-foreground dark:text-white font-display">
                {company.name}
              </span>
            </div>
          ))}
        </motion.div>
      </div>
    </div>
  );
}
