'use client';

import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/badge';
import { FileUser, BrainCircuit, Zap } from 'lucide-react';

const howItWorks = [
  {
    step: '01',
    title: 'Build Your Profile',
    description: 'Upload your resume — our AI parses your skills, experience, and domain strengths to build an intelligent candidate profile in seconds.',
    icon: FileUser,
    color: 'from-blue-500 to-indigo-600',
  },
  {
    step: '02',
    title: 'AI Finds Matches',
    description: 'Our engine aggregates live openings across company career portals and top job boards, scoring each role against your unique skills.',
    icon: BrainCircuit,
    color: 'from-purple-500 to-violet-600',
  },
  {
    step: '03',
    title: 'Apply Smarter',
    description: 'Discover relevant opportunities, explore hiring startups on the map, and optimize your resume with AI-powered insights — all in one place.',
    icon: Zap,
    color: 'from-emerald-500 to-teal-600',
  },
];

export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="py-20 sm:py-24 md:py-28 px-4 relative">
      <div className="max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-14 sm:mb-16">
          <Badge variant="pill" className="mb-3.5 px-4 py-1.5 text-xs font-semibold tracking-wide uppercase">
            How It Works
          </Badge>
          <h2 className="text-3xl sm:text-4xl md:text-[42px] font-extrabold mb-3.5 sm:mb-4 tracking-tight text-foreground font-display leading-tight">
            From signup to hired in 3 steps
          </h2>
          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl mx-auto">
            Gohyred's AI does the heavy lifting so you can focus on what matters — landing interviews.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-6 lg:gap-8 relative">
          <div
            className="hidden md:block absolute top-14 left-[34%] right-[34%] h-px"
            style={{ background: 'linear-gradient(90deg, transparent, oklch(0.53 0.24 258 / 0.4), transparent)' }}
          />

          {howItWorks.map((step, i) => {
            const Icon = step.icon;
            return (
              <motion.div
                key={step.step}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-50px' }}
                transition={{ delay: i * 0.15 }}
                className="text-center flex flex-col items-center"
              >
                <div className="relative inline-flex mb-5 sm:mb-6">
                  <div className={`w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-gradient-to-br ${step.color} flex items-center justify-center shadow-xl shadow-primary/10`}>
                    <Icon className="w-10 h-10 sm:w-11 sm:h-11 text-white" />
                  </div>
                  <span className="absolute -top-2 -right-2 sm:-top-2.5 sm:-right-2.5 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-background border-2 border-primary text-[10px] sm:text-[11px] font-extrabold text-primary flex items-center justify-center shadow-xs font-display">
                    {step.step}
                  </span>
                </div>
                <h3 className="font-bold text-lg sm:text-xl md:text-[22px] mb-2 text-foreground font-display leading-snug">
                  {step.title}
                </h3>
                <p className="text-sm sm:text-[15px] text-muted-foreground leading-relaxed max-w-xs mx-auto">
                  {step.description}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
