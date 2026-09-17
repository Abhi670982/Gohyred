'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileText, TrendingUp, CheckCircle2,
  LayoutGrid, Mail, Search, Brain, Target, Bookmark
} from 'lucide-react';

const slides = [
  {
    title: "AI-Powered Resume Parsing.",
    description: "Upload your PDF and our AI instantly extracts skills, experience, and builds your professional profile."
  },
  {
    title: "Multi-Source Job Aggregation.",
    description: "We scan LinkedIn, Indeed, Wellfound, Internshala and more — surfacing matched roles in real time."
  },
  {
    title: "Smart Match Scoring.",
    description: "Our AI engine compares your skills against every job to calculate a precise compatibility score."
  }
];

export function AuthIllustration() {
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % slides.length);
    }, 4500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center">

      {/* Floating Icons — ROUNDED SQUARES */}
      <motion.div
        animate={{ y: [0, -10, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
        className="absolute top-[20%] left-[10%] w-11 h-11 bg-white rounded-2xl flex items-center justify-center shadow-[0_8px_30px_rgb(0,0,0,0.12)] z-10"
      >
        <Mail className="w-5 h-5 text-blue-500" />
      </motion.div>

      <motion.div
        animate={{ y: [0, 10, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut", delay: 1 }}
        className="absolute top-[18%] right-[22%] w-10 h-10 bg-white/15 backdrop-blur-md rounded-xl flex items-center justify-center shadow-lg border border-white/20 z-0"
      >
        <FileText className="w-4 h-4 text-white" />
      </motion.div>

      <motion.div
        animate={{ y: [0, -12, 0] }}
        transition={{ duration: 5.5, repeat: Infinity, ease: "easeInOut", delay: 1.5 }}
        className="absolute bottom-[35%] right-[12%] w-11 h-11 bg-white rounded-2xl flex items-center justify-center shadow-[0_8px_30px_rgb(0,0,0,0.12)] z-10"
      >
        <LayoutGrid className="w-5 h-5 text-amber-500" />
      </motion.div>

      {/* Diamond shapes - bottom right */}
      <div className="absolute bottom-[12%] right-[6%] flex gap-2 z-0">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-6 h-6 rotate-45 border-[2px] border-white/40" style={{ borderRadius: '3px' }} />
        ))}
      </div>

      {/* ── Main Illustration Area — Dynamic Cards ── */}
      <div className="relative w-full max-w-[400px] h-[320px] flex items-center justify-center mt-4">
        <AnimatePresence mode="wait">

          {/* ═══ SLIDE 1: Resume Parsing ═══ */}
          {currentSlide === 0 && (
            <motion.div
              key="slide-resume"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.35 }}
              className="absolute inset-0 flex items-center justify-center"
            >
              {/* Background Glass Card */}
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="absolute top-0 left-6 right-6 h-[200px] bg-white/10 backdrop-blur-xl border border-white/20 rounded-[24px] p-6 shadow-2xl overflow-hidden z-0"
              >
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-white/80 text-[11px] font-semibold uppercase tracking-wider mb-1">Resume Upload</p>
                    <h3 className="text-white text-3xl font-extrabold">Parsed</h3>
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center border border-white/20">
                    <FileText className="w-4 h-4 text-white" />
                  </div>
                </div>
                {/* Animated skeleton lines representing extracted text */}
                <div className="flex flex-col gap-2 mt-3">
                  <motion.div initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ delay: 0.3, duration: 0.7 }} className="h-2.5 bg-white/15 rounded-full" />
                  <motion.div initial={{ width: 0 }} animate={{ width: '80%' }} transition={{ delay: 0.4, duration: 0.7 }} className="h-2.5 bg-white/15 rounded-full" />
                  <motion.div initial={{ width: 0 }} animate={{ width: '55%' }} transition={{ delay: 0.5, duration: 0.7 }} className="h-2.5 bg-white/15 rounded-full" />
                </div>
              </motion.div>

              {/* Foreground White Card */}
              <motion.div
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 110 }}
                transition={{ duration: 0.6, delay: 0.25, type: 'spring', bounce: 0.3 }}
                className="absolute top-0 w-[85%] bg-white rounded-[24px] p-5 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.3)] z-10"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                  <h4 className="text-slate-900 font-bold text-[15px]">Profile Generated</h4>
                  <CheckCircle2 className="w-5 h-5 text-blue-600" />
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-blue-100 flex items-center justify-center">
                        <Brain className="w-4 h-4 text-blue-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">Skills Extracted</p>
                        <p className="text-slate-900 text-xs font-bold">React, TypeScript, Node</p>
                      </div>
                    </div>
                    <span className="text-emerald-500 text-xs font-bold">+12</span>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-emerald-100 flex items-center justify-center">
                        <Target className="w-4 h-4 text-emerald-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">Domain Detected</p>
                        <p className="text-slate-900 text-xs font-bold">Frontend Engineering</p>
                      </div>
                    </div>
                    <span className="text-blue-600 text-xs font-bold">Auto</span>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* ═══ SLIDE 2: Multi-Source Aggregation ═══ */}
          {currentSlide === 1 && (
            <motion.div
              key="slide-aggregate"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.35 }}
              className="absolute inset-0 flex items-center justify-center"
            >
              {/* Background Glass Card */}
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="absolute top-0 left-6 right-6 h-[200px] bg-white/10 backdrop-blur-xl border border-white/20 rounded-[24px] p-6 shadow-2xl overflow-hidden z-0"
              >
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-white/80 text-[11px] font-semibold uppercase tracking-wider mb-1">Jobs Aggregated</p>
                    <h3 className="text-white text-3xl font-extrabold">14,290</h3>
                  </div>
                  <div className="flex items-center gap-1 text-emerald-300 text-sm font-medium">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                {/* Faux Bar Graph */}
                <div className="flex items-end justify-between gap-2 h-[60px] w-full absolute bottom-4 left-0 px-6">
                  {[35, 50, 40, 65, 45, 55, 48].map((height, i) => (
                    <motion.div
                      key={i}
                      initial={{ height: 0 }}
                      animate={{ height: `${height}%` }}
                      transition={{ duration: 0.7, delay: 0.3 + i * 0.06 }}
                      className="w-full bg-white/20 rounded-t-sm"
                    />
                  ))}
                </div>
              </motion.div>

              {/* Foreground White Card */}
              <motion.div
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 110 }}
                transition={{ duration: 0.6, delay: 0.25, type: 'spring', bounce: 0.3 }}
                className="absolute top-0 w-[85%] bg-white rounded-[24px] p-5 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.3)] z-10"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                  <h4 className="text-slate-900 font-bold text-[15px]">Live Sources</h4>
                  <div className="w-5 h-5 rounded-lg border border-slate-200 flex items-center justify-center">
                    <Search className="w-3.5 h-3.5 text-indigo-600" />
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-blue-100 flex items-center justify-center">
                        <Search className="w-4 h-4 text-blue-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">Platforms</p>
                        <p className="text-slate-900 text-xs font-bold">LinkedIn, Indeed, +3</p>
                      </div>
                    </div>
                    <span className="text-emerald-600 text-[10px] font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">Synced</span>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center">
                        <Bookmark className="w-4 h-4 text-amber-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">Saved Jobs</p>
                        <p className="text-slate-900 text-xs font-bold">47 Bookmarked</p>
                      </div>
                    </div>
                    <span className="text-blue-600 text-[10px] font-bold bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">Track</span>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* ═══ SLIDE 3: AI Match Scoring + ATS Optimization ═══ */}
          {currentSlide === 2 && (
            <motion.div
              key="slide-match"
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 12 }}
              transition={{ duration: 0.35 }}
              className="absolute inset-0 flex items-center justify-center"
            >
              {/* Background Glass Card */}
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="absolute top-0 left-6 right-6 h-[200px] bg-white/10 backdrop-blur-xl border border-white/20 rounded-[24px] p-6 shadow-2xl overflow-hidden z-0"
              >
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-white/80 text-[11px] font-semibold uppercase tracking-wider mb-1">Avg Match Score</p>
                    <h3 className="text-white text-3xl font-extrabold">87%</h3>
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-emerald-400/20 border border-emerald-400/40 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  </div>
                </div>
                {/* Progress segments */}
                <div className="flex gap-1.5 mt-5">
                  {[92, 87, 78, 95, 81].map((score, i) => (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1.5">
                      <motion.div
                        className="w-full bg-white/10 rounded-full h-[50px] relative overflow-hidden"
                      >
                        <motion.div
                          initial={{ height: 0 }}
                          animate={{ height: `${score}%` }}
                          transition={{ delay: 0.3 + i * 0.1, duration: 0.8 }}
                          className="absolute bottom-0 left-0 right-0 bg-emerald-400/40 rounded-full"
                        />
                      </motion.div>
                      <span className="text-[8px] text-white/40 font-bold">J{i + 1}</span>
                    </div>
                  ))}
                </div>
              </motion.div>

              {/* Foreground White Card */}
              <motion.div
                initial={{ opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: 110 }}
                transition={{ duration: 0.6, delay: 0.25, type: 'spring', bounce: 0.3 }}
                className="absolute top-0 w-[85%] bg-white rounded-[24px] p-5 shadow-[0_30px_60px_-15px_rgba(0,0,0,0.3)] z-10"
              >
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                  <h4 className="text-slate-900 font-bold text-[15px]">AI Match Engine</h4>
                  <div className="w-5 h-5 rounded-lg border border-slate-200 flex items-center justify-center">
                    <CheckCircle2 className="w-3.5 h-3.5 text-purple-600" />
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-purple-100 flex items-center justify-center">
                        <Brain className="w-4 h-4 text-purple-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">Skill Matching</p>
                        <p className="text-slate-900 text-xs font-bold">12 of 14 Skills Met</p>
                      </div>
                    </div>
                    <span className="text-emerald-500 text-xs font-bold">87%</span>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-orange-100 flex items-center justify-center">
                        <Target className="w-4 h-4 text-orange-600" />
                      </div>
                      <div>
                        <p className="text-slate-400 text-[10px] font-bold uppercase tracking-wider mb-0.5">ATS Score</p>
                        <p className="text-slate-900 text-xs font-bold">Optimized Resume</p>
                      </div>
                    </div>
                    <span className="text-blue-600 text-xs font-bold">95%</span>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}

        </AnimatePresence>
      </div>

      {/* Auto-sliding Carousel Text Area */}
      <div className="mt-8 px-6 text-center w-full max-w-[360px] h-[90px] relative z-20">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentSlide}
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.3 }}
            className="absolute inset-0 flex flex-col items-center justify-start"
          >
            <h2 className="text-xl xl:text-2xl font-bold text-white mb-2 font-sans leading-tight">
              {slides[currentSlide].title}
            </h2>
            <p className="text-white/70 text-[13px] xl:text-sm leading-relaxed max-w-[300px]">
              {slides[currentSlide].description}
            </p>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Carousel Indicators - Line style */}
      <div className="flex items-center justify-center gap-2 mt-4 pb-4 z-20" role="tablist" aria-label="Slides">
        {slides.map((_, i) => (
          <button
            type="button"
            key={i}
            onClick={() => setCurrentSlide(i)}
            aria-label={`Go to slide ${i + 1}`}
            aria-selected={currentSlide === i}
            role="tab"
            className={`transition-all duration-300 rounded-full ${
              currentSlide === i ? 'w-8 h-1.5 bg-white' : 'w-3 h-1.5 bg-white/40 hover:bg-white/60'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
