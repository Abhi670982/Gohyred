'use client';

import { motion } from 'framer-motion';
import { BarChart3, LineChart, PieChart, TrendingUp, ArrowRight } from 'lucide-react';
import Link from 'next/link';

export default function DashboardAnalyticsPage() {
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
          <h1 className="text-4xl md:text-5xl font-extrabold mb-6 tracking-tight text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Dashboard Analytics
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Transform your job search into a data-driven strategy. Get clear insights on what is working and where to improve.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-20">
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
              className="bg-card border border-border/50 rounded-3xl p-8 hover:border-primary/30 transition-all duration-300 flex items-start gap-6 shadow-sm"
            >
              <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center shrink-0 text-primary">
                <feature.icon className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-xl font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>{feature.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{feature.desc}</p>
              </div>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="relative overflow-hidden rounded-3xl bg-card border border-border/60 p-12 text-center"
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-transparent pointer-events-none" />
          <h2 className="text-3xl font-bold mb-4 relative z-10">Stop guessing. Start analyzing.</h2>
          <p className="text-lg text-muted-foreground mb-8 max-w-xl mx-auto relative z-10">
            Gain the insights you need to optimize your approach and land your next role faster.
          </p>
          <Link href="/sign-up" className="relative z-10 inline-flex items-center gap-2 px-8 py-4 rounded-full bg-primary text-white font-semibold hover:opacity-90 transition-opacity shadow-lg shadow-primary/25">
            View Your Analytics <ArrowRight className="w-5 h-5" />
          </Link>
        </motion.div>
      </div>
    </div>
  );
}
