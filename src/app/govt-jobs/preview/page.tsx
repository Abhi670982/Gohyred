"use client";

import React from "react";
import { GovtJobsHero } from "@/components/govt-jobs/govt-jobs-hero";

export default function GovtJobsPreviewPage() {
  return (
    <main className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans">
      <GovtJobsHero />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="text-center p-12 text-slate-400 text-sm border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
          Job listings and table section will appear here
        </div>
      </div>
    </main>
  );
}
