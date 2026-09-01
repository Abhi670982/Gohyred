'use client';

import { motion } from 'framer-motion';
import { FileCheck, Sparkles, Target, Zap, ArrowRight } from 'lucide-react';
import Link from 'next/link';

export default function AIResumeOptimizationPage() {
  return (
    <div className="min-h-screen pt-24 pb-16 bg-background">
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
          <h1 className="text-4xl md:text-5xl font-extrabold mb-6 tracking-tight text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            AI Resume Optimization
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Ensure your resume beats the ATS and catches the recruiter's eye with our advanced AI-powered scoring and recommendations.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-20">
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
              className="bg-card border border-border/50 rounded-3xl p-8 hover:border-primary/30 transition-all duration-300 text-center shadow-sm"
            >
              <div className="w-14 h-14 bg-primary/10 rounded-2xl flex items-center justify-center mx-auto mb-6 text-primary">
                <feature.icon className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold mb-3" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>{feature.title}</h3>
              <p className="text-muted-foreground">{feature.desc}</p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="bg-gradient-to-r from-primary/10 to-transparent border border-primary/20 rounded-3xl p-12 flex flex-col md:flex-row items-center justify-between gap-8"
        >
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-3xl font-bold mb-4">Land more interviews.</h2>
            <p className="text-lg text-muted-foreground">
              A well-optimized resume is your ticket to the interview stage. Let our AI guide you to the perfect polish.
            </p>
          </div>
          <div className="flex-shrink-0">
            <Link href="/sign-up" className="inline-flex items-center gap-2 px-8 py-4 rounded-full bg-primary text-white font-semibold hover:opacity-90 transition-opacity shadow-lg shadow-primary/25">
              Optimize Resume <ArrowRight className="w-5 h-5" />
            </Link>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
