'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, LineChart, PieChart, TrendingUp, ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { AuthRequiredModal } from '@/components/auth-required-view';

export default function DashboardAnalyticsPage() {
  const router = useRouter();
  const { isSignedIn, isLoaded } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);

  const handleCtaClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isLoaded && isSignedIn) {
      router.push('/dashboard');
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
            <BarChart3 className="w-10 h-10" />
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-[52px] font-extrabold mb-4 sm:mb-6 tracking-tight text-foreground font-display leading-[1.12]">
            Dashboard Analytics
          </h1>
          <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Transform your job search into a data-driven strategy. Get clear insights on what is working and where to improve.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 mb-16 sm:mb-20">
          {[
            { icon: PieChart, title: 'Plan Usage Tracking', desc: 'Monitor your daily limits for job accesses, searches, and resume uploads in real-time.' },
            { icon: LineChart, title: 'Activity Trends', desc: 'Visualize your job view activity over the week to maintain consistent search momentum.' },
            { icon: TrendingUp, title: 'Resume Intelligence', desc: 'Gain insights into your profile with AI-detected domains, active skills, and suggested roles.' },
            { icon: BarChart3, title: 'Quick Access Stats', desc: 'Instantly view available jobs, your saved roles, and total visited openings at a glance.' },
          ].map((feature, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: i * 0.1 }}
              className="bg-card border border-border/50 rounded-3xl p-6 sm:p-8 flex items-start gap-5 sm:gap-6 shadow-sm"
            >
              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-primary/10 rounded-2xl flex items-center justify-center shrink-0 text-primary">
                <feature.icon className="w-6 h-6 sm:w-7 sm:h-7" />
              </div>
              <div>
                <h3 className="text-lg sm:text-xl font-bold mb-1.5 sm:mb-2 text-foreground font-display leading-snug">{feature.title}</h3>
                <p className="text-sm sm:text-[15px] md:text-base text-muted-foreground leading-relaxed">{feature.desc}</p>
              </div>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="relative overflow-hidden rounded-3xl bg-card border border-border/60 p-8 sm:p-12 text-center"
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-transparent pointer-events-none" />
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold mb-3 sm:mb-4 relative z-10 text-foreground tracking-tight font-display leading-tight">
            Stop guessing. Start analyzing.
          </h2>
          <p className="text-sm sm:text-base md:text-lg text-muted-foreground mb-6 sm:mb-8 max-w-xl mx-auto relative z-10 leading-relaxed">
            Gain the insights you need to optimize your approach and land your next role faster.
          </p>
          <button
            type="button"
            onClick={handleCtaClick}
            className="relative z-10 inline-flex items-center gap-2 px-7 sm:px-8 py-3.5 sm:py-4 rounded-full bg-primary text-white font-semibold text-sm sm:text-base hover:opacity-90 transition-opacity shadow-lg shadow-primary/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            View Your Analytics <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </motion.div>
      </div>

      <AuthRequiredModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        redirectUrl="/dashboard"
      />
    </div>
  );
}
