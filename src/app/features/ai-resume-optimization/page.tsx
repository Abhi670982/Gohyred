'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { FileCheck, Sparkles, Target, Zap, ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { AuthRequiredModal } from '@/components/auth-required-view';

export default function AIResumeOptimizationPage() {
  const router = useRouter();
  const { isSignedIn, isLoaded } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);

  const handleCtaClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isLoaded && isSignedIn) {
      router.push('/resume');
    } else {
      setShowAuthModal(true);
    }
  };

  return (
    <div className="min-h-screen pt-8 pb-16 bg-background">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-16"
        >
          <div className="inline-flex items-center justify-center p-4 bg-primary/10 rounded-2xl mb-6 text-primary">
            <FileCheck className="w-10 h-10" />
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-[52px] font-extrabold mb-4 sm:mb-6 tracking-tight text-foreground font-display leading-[1.12]">
            AI Resume Optimization
          </h1>
          <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Ensure your resume beats the ATS and catches the recruiter's eye with our advanced AI-powered scoring and recommendations.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 mb-16 sm:mb-20">
          {[
            { icon: Sparkles, title: 'Smart Scoring', desc: 'Get an instant score on how well your resume matches specific job descriptions.' },
            { icon: Target, title: 'Keyword Optimization', desc: 'Discover missing keywords and skills that applicant tracking systems look for.' },
            { icon: Zap, title: 'Actionable Suggestions', desc: 'Receive line-by-line recommendations to make your bullet points more impactful.' },
          ].map((feature, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: i * 0.1 }}
              className="bg-card border border-border/50 rounded-3xl p-6 sm:p-8 text-center shadow-sm flex flex-col items-center"
            >
              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-primary/10 rounded-2xl flex items-center justify-center mb-5 sm:mb-6 text-primary">
                <feature.icon className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <h3 className="text-lg sm:text-xl font-bold mb-2 sm:mb-3 text-foreground font-display leading-snug">{feature.title}</h3>
              <p className="text-sm sm:text-[15px] md:text-base text-muted-foreground leading-relaxed">{feature.desc}</p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="bg-gradient-to-r from-primary/10 to-transparent border border-primary/20 rounded-3xl p-8 sm:p-12 flex flex-col md:flex-row items-center justify-between gap-6 sm:gap-8"
        >
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold mb-3 sm:mb-4 text-foreground tracking-tight font-display leading-tight">
              Land more interviews.
            </h2>
            <p className="text-sm sm:text-base md:text-lg text-muted-foreground leading-relaxed max-w-xl">
              A well-optimized resume is your ticket to the interview stage. Let our AI guide you to the perfect polish.
            </p>
          </div>
          <div className="flex-shrink-0">
            <button
              type="button"
              onClick={handleCtaClick}
              className="inline-flex items-center gap-2 px-7 sm:px-8 py-3.5 sm:py-4 rounded-full bg-primary text-white font-semibold text-sm sm:text-base hover:opacity-90 transition-opacity shadow-lg shadow-primary/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              Optimize Resume <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </motion.div>
      </div>

      <AuthRequiredModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        redirectUrl="/resume"
      />
    </div>
  );
}
