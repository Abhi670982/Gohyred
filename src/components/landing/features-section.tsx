'use client';

import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/badge';
import { features } from '@/lib/data';
import {
  Brain, Zap, Target, BarChart3, FileText, Search, History, CheckCircle2, Radar
} from 'lucide-react';

const iconMap: Record<string, React.ComponentType<any>> = {
  brain: Brain, zap: Zap, target: Target,
  'bar-chart': BarChart3, 'file-text': FileText,
  search: Search, history: History, radar: Radar,
};

export default function FeaturesSection() {
  return (
    <section id="features" className="pt-12 md:pt-16 pb-24 md:pb-28 px-4 relative">
      <div className="absolute inset-0 -z-10" style={{ background: 'radial-gradient(ellipse 70% 50% at 50% 0%, oklch(0.53 0.24 258 / 0.04), transparent 70%)' }} />
      <div className="max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
            Platform Features
          </Badge>
          <h2 className="text-3xl md:text-4xl font-bold mb-4 text-balance" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Everything you need to land your dream job
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed">Powerful AI tools and real-time intelligence to supercharge your job search.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {features.map((feature, i) => {
            const IconComponent = iconMap[feature.icon] || Brain;
            const isRadar = feature.icon === 'radar';

            return (
              <motion.div
                key={feature.title}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-50px' }}
                transition={{ delay: i * 0.08, duration: 0.5 }}
              >
                <div
                  className={`card-premium card-hover p-6 group h-full flex flex-col relative transition-all duration-300 ${isRadar ? 'border-primary/30 dark:border-primary/30 shadow-md shadow-primary/5' : ''}`}
                >
                  <div className="flex items-start justify-between mb-5">
                    <div className="w-11 h-11 rounded-xl gradient-subtle flex items-center justify-center text-primary group-hover:scale-110 transition-transform duration-300">
                      <IconComponent className="w-5 h-5" />
                    </div>
                    {isRadar && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary text-white tracking-wider uppercase">
                        New
                      </span>
                    )}
                  </div>
                  <h3 className="font-semibold text-sm mb-2 group-hover:text-primary transition-colors">
                    {feature.title}
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed mb-4 flex-1">{feature.description}</p>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-primary mt-auto">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {feature.highlight}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
