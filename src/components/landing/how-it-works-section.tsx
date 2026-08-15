'use client';

import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/badge';
import { FileText, Brain, Zap } from 'lucide-react';

const howItWorks = [
  { step: '01', title: 'Build Your Profile', description: 'Upload your resume — our AI extracts skills, detects your domain, and builds your career DNA automatically.', icon: FileText, color: 'from-blue-500 to-indigo-600' },
  { step: '02', title: 'AI Finds Matches', description: 'Our engine scans LinkedIn, Indeed, Wellfound, Internshala and company career pages, scoring each role against your profile.', icon: Brain, color: 'from-purple-500 to-violet-600' },
  { step: '03', title: 'Apply Smarter', description: 'Save roles for later, and get real-time insights — all in a unified command center.', icon: Zap, color: 'from-emerald-500 to-teal-600' },
];

export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="py-28 px-4 relative">
      <div className="max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
            ✦ How It Works
          </Badge>
          <h2 className="text-3xl md:text-4xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            From signup to hired in 3 steps
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed">Gohyred's AI does the heavy lifting so you can focus on what matters — interviews.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
          <div className="hidden md:block absolute top-14 left-[34%] right-[34%] h-px"
            style={{ background: 'linear-gradient(90deg, transparent, oklch(0.53 0.24 258 / 0.4), transparent)' }} />

          {howItWorks.map((step, i) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.step}
                initial={{ opacity: 0, y: 28 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-50px' }}
                transition={{ delay: i * 0.15 }}
                className="text-center group"
              >
                <div className="relative inline-flex mb-6">
                  <div className={`w-28 h-28 rounded-3xl bg-gradient-to-br ${step.color} flex items-center justify-center shadow-xl group-hover:scale-105 transition-transform duration-300`}>
                    <Icon className="w-11 h-11 text-white" />
                  </div>
                  <span className="absolute -top-2.5 -right-2.5 w-8 h-8 rounded-full bg-background border-2 border-primary text-[11px] font-extrabold text-primary flex items-center justify-center shadow-sm">
                    {step.step}
                  </span>
                </div>
                <h3 className="font-bold text-lg mb-2">{step.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed max-w-xs mx-auto">{step.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
