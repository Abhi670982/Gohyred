"use client";

import React from "react";
import { Languages } from "lucide-react";
import { GovtJobsLang } from "@/lib/govt-jobs-i18n";

interface GovtJobLanguageToggleProps {
  lang: GovtJobsLang;
  onLanguageChange: (newLang: GovtJobsLang) => void;
  className?: string;
}

export function GovtJobLanguageToggle({
  lang,
  onLanguageChange,
  className = "",
}: GovtJobLanguageToggleProps) {
  return (
    <div
      role="group"
      aria-label="Language selection"
      className={`inline-flex items-center p-0.5 sm:p-1 rounded-xl bg-card border border-border/80 shadow-xs backdrop-blur-sm select-none ${className}`}
    >
      <div className="flex items-center pl-2 pr-1.5 text-muted-foreground/70 hidden xs:flex">
        <Languages className="w-3.5 h-3.5 text-primary/80" />
      </div>

      <div className="flex items-center gap-0.5 relative">
        {/* English Button */}
        <button
          type="button"
          onClick={() => onLanguageChange("en")}
          className={`relative px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-[13px] font-semibold rounded-lg transition-all duration-200 cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            lang === "en"
              ? "bg-primary text-primary-foreground shadow-xs shadow-primary/20 ring-1 ring-primary/30"
              : "text-muted-foreground hover:text-foreground hover:bg-accent/60"
          }`}
          aria-pressed={lang === "en"}
          title="Switch to English"
        >
          <span>English</span>
        </button>

        {/* Hindi Button */}
        <button
          type="button"
          onClick={() => onLanguageChange("hi")}
          className={`relative px-2.5 sm:px-3 py-1 sm:py-1.5 text-xs sm:text-[13px] font-semibold rounded-lg transition-all duration-200 cursor-pointer flex items-center gap-1.5 active:scale-95 ${
            lang === "hi"
              ? "bg-primary text-primary-foreground shadow-xs shadow-primary/20 ring-1 ring-primary/30"
              : "text-muted-foreground hover:text-foreground hover:bg-accent/60 font-medium"
          }`}
          aria-pressed={lang === "hi"}
          title="हिन्दी में देखें"
        >
          <span>हिन्दी</span>
        </button>
      </div>
    </div>
  );
}
