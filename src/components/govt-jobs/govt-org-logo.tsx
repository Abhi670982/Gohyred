"use client";

import React, { useState, useMemo } from "react";
import Image from "next/image";

interface GovtOrgLogoProps {
  orgName?: string | null;
  jobTitle?: string | null;
  logoUrl?: string | null;
  officialUrl?: string | null; // Kept for interface compatibility but ignored for rendering to ensure crisp 4K SVGs
  className?: string;
  size?: number;
}

const COLORS = [
  "#2563eb", "#db2777", "#ea580c", "#16a34a", "#9333ea",
  "#0891b2", "#dc2626", "#4f46e5", "#059669", "#ca8a04"
];

function getStringHash(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

export function GovtOrgLogo({
  orgName = "",
  jobTitle = "",
  logoUrl,
  officialUrl,
  className = "",
  size = 56,
}: GovtOrgLogoProps) {
  const [imageError, setImageError] = useState(false);

  // If a valid custom logoUrl is provided (like from DB) and hasn't failed, show it.
  if (logoUrl && !imageError && logoUrl.startsWith("http") && !logoUrl.includes('placeholder')) {
    return (
      <div
        className={`relative shrink-0 flex items-center justify-center overflow-hidden rounded-xl bg-white dark:bg-card border border-border/60 ${className}`}
        style={className.includes('w-') ? {} : { width: size, height: size }}
      >
        <Image
          src={logoUrl}
          alt={orgName || "Organization Logo"}
          width={size}
          height={size}
          className="object-contain p-1 w-full h-full"
          onError={() => setImageError(true)}
          unoptimized
        />
      </div>
    );
  }

  const combined = `${orgName || ""} ${jobTitle || ""}`.toLowerCase();
  const containerClass = `relative shrink-0 flex items-center justify-center overflow-hidden rounded-xl border border-border/60 shadow-2xs ${className}`;
  const containerStyle = className.includes('w-') ? {} : { width: size, height: size };

  // ==========================================
  // HIGH-QUALITY 4K SVG LOGOS
  // ==========================================

  // 1. Madhya Pradesh (MPESB, MP Police, MPPSC)
  if (combined.includes("mpesb") || combined.includes("mp police") || combined.includes("mppsc") || combined.includes("madhya pradesh") || combined.includes("vyapam")) {
    return (
      <div className={`${containerClass} bg-white dark:bg-slate-900`} style={containerStyle} title="Madhya Pradesh Government">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1.5" aria-label="MP Government Emblem">
          {/* MP Banyan Tree Emblem */}
          <circle cx="50" cy="50" r="46" fill="#15803d" />
          <circle cx="50" cy="50" r="42" fill="#ffffff" />
          <circle cx="50" cy="50" r="38" fill="#166534" />
          <circle cx="50" cy="50" r="32" fill="#ffffff" />
          
          {/* Banyan Tree & Lion Capital Base */}
          <path d="M40,65 Q50,30 60,65 Z" fill="#b91c1c" />
          <path d="M35,55 Q50,20 65,55" fill="none" stroke="#15803d" strokeWidth="4" />
          <path d="M30,45 Q50,15 70,45" fill="none" stroke="#15803d" strokeWidth="3" />
          <path d="M45,70 L55,70 L55,40 L45,40 Z" fill="#b91c1c" />
          
          {/* Ashoka Pillars (simplified center) */}
          <rect x="47" y="30" width="6" height="15" fill="#facc15" />
          <circle cx="50" cy="26" r="4" fill="#facc15" />
          
          <text x="50" y="85" textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="bold" letterSpacing="0.5">
            {combined.includes("police") ? "MP POLICE" : combined.includes("mpesb") ? "MPESB" : "M.P. GOVT"}
          </text>
        </svg>
      </div>
    );
  }

  // 2. Uttar Pradesh (UPSSSC, UPPSC, UP Police)
  if (combined.includes("upsssc") || combined.includes("uppsc") || combined.includes("up police") || combined.includes("uttar pradesh") || combined.includes("upprpb")) {
    return (
      <div className={`${containerClass} bg-white`} style={containerStyle} title="Uttar Pradesh Government">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="UP Government Emblem">
          <circle cx="50" cy="50" r="46" fill="#1e3a8a" />
          <circle cx="50" cy="50" r="43" fill="#ffffff" />
          <circle cx="50" cy="50" r="38" fill="#1e3a8a" />
          <circle cx="50" cy="50" r="34" fill="#ffffff" />
          
          {/* Authentic UP Bow & Arrow + Fishes */}
          {/* Bow & Arrow */}
          <path d="M50,20 L50,55 M40,25 C55,15 55,15 60,25" stroke="#b91c1c" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <polygon points="50,15 47,21 53,21" fill="#b91c1c" />
          
          {/* Fishes */}
          <path d="M26,40 C18,45 18,55 26,60 C32,55 32,45 26,40 Z" fill="#1e3a8a" />
          <path d="M74,40 C82,45 82,55 74,60 C68,55 68,45 74,40 Z" fill="#1e3a8a" />
          
          {/* Ganga Yamuna Sangam */}
          <path d="M30,65 Q40,60 50,65 Q60,70 70,65" stroke="#0ea5e9" strokeWidth="2.5" fill="none" />
          <path d="M35,72 Q45,67 50,72 Q55,77 65,72" stroke="#0ea5e9" strokeWidth="2.5" fill="none" />
          
          <text x="50" y="91" textAnchor="middle" fill="#1e3a8a" fontSize="7.5" fontWeight="900" letterSpacing="0.5">
            {combined.includes("upsssc") ? "UPSSSC" : combined.includes("police") ? "UP POLICE" : "UTTAR PRADESH"}
          </text>
        </svg>
      </div>
    );
  }

  // 3. Indian Railways / RRB / Southern Railway
  if (combined.includes("railway") || combined.includes("rrb") || combined.includes("rrc") || combined.includes("southern railway")) {
    return (
      <div className={`${containerClass} bg-white`} style={containerStyle} title="Indian Railways">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="Indian Railways Logo">
          <circle cx="50" cy="50" r="46" fill="#be123c" />
          <circle cx="50" cy="50" r="42" fill="#ffffff" />
          <circle cx="50" cy="50" r="39" fill="#be123c" />
          <circle cx="50" cy="50" r="35" fill="#ffffff" />
          
          {/* Classic Steam Engine Front */}
          <path d="M36,40 L64,40 L64,65 L36,65 Z" fill="#0f172a" />
          <circle cx="50" cy="48" r="8" fill="#eab308" stroke="#ffffff" strokeWidth="1.5" />
          <path d="M30,65 L70,65 L75,75 L25,75 Z" fill="#b91c1c" />
          <rect x="42" y="25" width="16" height="15" fill="#0f172a" />
          
          {/* 17 Stars representing zones */}
          <circle cx="50" cy="18" r="1.5" fill="#be123c" />
          <circle cx="34" cy="22" r="1.5" fill="#be123c" />
          <circle cx="66" cy="22" r="1.5" fill="#be123c" />
          <circle cx="20" cy="36" r="1.5" fill="#be123c" />
          <circle cx="80" cy="36" r="1.5" fill="#be123c" />
          
          <text x="50" y="90" textAnchor="middle" fill="#be123c" fontSize="8" fontWeight="bold">
            {combined.includes("southern") ? "SOUTHERN RLY" : "INDIAN RAILWAYS"}
          </text>
        </svg>
      </div>
    );
  }

  // 4. UPSC (Union Public Service Commission)
  if (combined.includes("upsc") || combined.includes("civil service") || combined.includes("nda") || combined.includes("cds")) {
    return (
      <div className={`${containerClass} bg-[#450a0a]`} style={containerStyle} title="UPSC">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="UPSC Logo">
          {/* Detailed UPSC Seal */}
          <circle cx="50" cy="50" r="46" fill="#7f1d1d" stroke="#fef08a" strokeWidth="2.5" />
          <circle cx="50" cy="50" r="41" fill="#450a0a" stroke="#ca8a04" strokeWidth="1.5" strokeDasharray="2,2" />
          
          {/* Detailed Ashoka Pillars */}
          <path d="M42,25 C42,20 58,20 58,25 L56,52 L44,52 Z" fill="#facc15" />
          <circle cx="50" cy="18" r="6" fill="#facc15" />
          <path d="M38,28 Q44,28 42,38 L44,52 L36,52 Z" fill="#eab308" />
          <path d="M62,28 Q56,28 58,38 L56,52 L64,52 Z" fill="#eab308" />
          
          {/* Dharma Wheel Base */}
          <rect x="36" y="52" width="28" height="6" fill="#facc15" />
          <circle cx="50" cy="55" r="3" fill="#450a0a" />
          <rect x="30" y="58" width="40" height="4" rx="2" fill="#eab308" />
          
          <rect x="24" y="66" width="52" height="16" rx="4" fill="#ca8a04" />
          <text x="50" y="77" textAnchor="middle" fill="#450a0a" fontSize="12" fontWeight="900" letterSpacing="1.5">
            UPSC
          </text>
        </svg>
      </div>
    );
  }

  // 5. SSC (Staff Selection Commission)
  if (combined.includes("ssc") || combined.includes("cgl") || combined.includes("chsl")) {
    return (
      <div className={`${containerClass} bg-[#064e3b]`} style={containerStyle} title="SSC">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="SSC Logo">
          <circle cx="50" cy="50" r="46" fill="#047857" stroke="#34d399" strokeWidth="2" />
          <circle cx="50" cy="50" r="40" fill="#022c22" />
          
          {/* Central Logo - Modern SSC crest */}
          <path d="M30,30 L70,30 L70,55 C70,68 50,78 50,78 C50,78 30,68 30,55 Z" fill="#ffffff" />
          <path d="M34,34 L66,34 L66,54 C66,64 50,73 50,73 C50,73 34,64 34,54 Z" fill="#b91c1c" />
          <circle cx="50" cy="22" r="4" fill="#facc15" />
          
          <text x="50" y="57" textAnchor="middle" fill="#ffffff" fontSize="18" fontWeight="900" fontFamily="sans-serif">
            SSC
          </text>
        </svg>
      </div>
    );
  }

  // 6. Defence (Army, Navy, Air Force)
  if (combined.includes("defence") || combined.includes("army") || combined.includes("navy") || combined.includes("air force") || combined.includes("agniveer")) {
    const isNavy = combined.includes("navy");
    const isAirForce = combined.includes("air force") || combined.includes("afcat");
    const bg = isNavy ? "#1e3a8a" : isAirForce ? "#0284c7" : "#14532d";
    
    return (
      <div className={`${containerClass}`} style={{ ...containerStyle, backgroundColor: bg }} title="Indian Armed Forces">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="Defence Forces Emblem">
          <circle cx="50" cy="50" r="46" fill="none" stroke="#facc15" strokeWidth="3" />
          {isNavy ? (
            <path d="M50,20 L50,80 M35,35 L65,35 M25,65 C25,85 75,85 75,65" fill="none" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
          ) : isAirForce ? (
            <>
              <path d="M20,60 Q50,20 80,60" fill="none" stroke="#facc15" strokeWidth="5" />
              <circle cx="50" cy="50" r="12" fill="#ffffff" stroke="#b91c1c" strokeWidth="4" />
            </>
          ) : (
            <>
              <line x1="25" y1="75" x2="75" y2="25" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
              <line x1="25" y1="25" x2="75" y2="75" stroke="#facc15" strokeWidth="4" strokeLinecap="round" />
              <circle cx="50" cy="50" r="15" fill={bg} stroke="#facc15" strokeWidth="3" />
            </>
          )}
          <circle cx="50" cy="50" r="4" fill="#ff9933" />
        </svg>
      </div>
    );
  }

  // 7. Banking / SBI / IBPS / RBI
  if (combined.includes("bank") || combined.includes("sbi") || combined.includes("ibps") || combined.includes("rbi") || combined.includes("pnb")) {
    return (
      <div className={`${containerClass} bg-[#0c4a6e]`} style={containerStyle} title="Banking Institution">
        <svg viewBox="0 0 100 100" className="w-full h-full p-1" aria-label="Bank Logo">
          <circle cx="50" cy="50" r="46" fill="#0284c7" stroke="#bae6fd" strokeWidth="2" />
          <path d="M20,65 L80,65 L80,75 L20,75 Z" fill="#ffffff" />
          <path d="M30,35 L30,65 M43,35 L43,65 M57,35 L57,65 M70,35 L70,65" stroke="#ffffff" strokeWidth="6" />
          <path d="M50,15 L85,35 L15,35 Z" fill="#ffffff" />
          <text x="50" y="92" textAnchor="middle" fill="#ffffff" fontSize="12" fontWeight="900">
            {combined.includes("ibps") ? "IBPS" : combined.includes("sbi") ? "SBI" : "BANK"}
          </text>
        </svg>
      </div>
    );
  }

  // 8. Default: Beautiful Dynamic 4K Generic Government Emblem Fallback
  return (
    <div className={`${containerClass} bg-white dark:bg-slate-900`} style={containerStyle} title={orgName || jobTitle || "Government Job"}>
      <svg viewBox="0 0 100 100" className="w-full h-full p-1.5" aria-label="Government Emblem">
        <circle cx="50" cy="50" r="46" fill="none" stroke="#d97706" strokeWidth="2.5" />
        <circle cx="50" cy="50" r="41" fill="#f8fafc" />
        <circle cx="50" cy="50" r="37" fill="none" stroke="#b45309" strokeWidth="1" strokeDasharray="2 2" />
        
        {/* Ashoka Lions Capital Abstract */}
        <path d="M40,28 C40,20 60,20 60,28 L57,52 L43,52 Z" fill="#b45309" />
        <circle cx="50" cy="18" r="5" fill="#d97706" />
        <path d="M35,32 Q42,32 40,42 L43,52 L33,52 Z" fill="#d97706" />
        <path d="M65,32 Q58,32 60,42 L57,52 L67,52 Z" fill="#d97706" />
        
        {/* Base and Chakra */}
        <rect x="35" y="52" width="30" height="7" fill="#92400e" />
        <circle cx="50" cy="55.5" r="2.5" fill="#f8fafc" />
        <rect x="28" y="59" width="44" height="4" rx="1.5" fill="#b45309" />
        <path d="M22,65 L78,65 L72,73 L28,73 Z" fill="#92400e" />
        
        <text x="50" y="88" textAnchor="middle" fill="#0f172a" fontSize="8" fontWeight="bold" letterSpacing="0.5" className="dark:fill-slate-300">
          GOVT JOB
        </text>
      </svg>
    </div>
  );
}
