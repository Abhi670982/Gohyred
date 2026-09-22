'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { History, CheckCircle2, ArrowRight, Kanban, BellRing, Clock } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { AuthRequiredModal } from '@/components/auth-required-view';

export default function VirtualJobTrackingPage() {
  const router = useRouter();
  const { isSignedIn, isLoaded } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);

  const handleCtaClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isLoaded && isSignedIn) {
      router.push('/jobs/saved');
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
            <History className="w-10 h-10" />
          </div>
          <h1 className="text-4xl md:text-5xl font-extrabold mb-6 tracking-tight text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Virtual Job Tracking
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Never lose track of an application again. Organize your entire job hunt in one visual, always-current workspace.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-20">
          {[
            { icon: Kanban, title: 'Visual Pipeline', desc: 'Move applications through custom stages from applied to hired.' },
            { icon: BellRing, title: 'Smart Reminders', desc: 'Get notified when it is time to follow up or prepare for an interview.' },
            { icon: Clock, title: 'Timeline History', desc: 'View the complete history and notes for every single opportunity.' },
          ].map((feature, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: i * 0.1 }}
              className="bg-card border border-border/50 rounded-3xl p-8 shadow-sm"
            >
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-6 text-primary">
                <feature.icon className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>{feature.title}</h3>
              <p className="text-muted-foreground">{feature.desc}</p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6, delay: 0.4 }}
          className="bg-primary/5 border border-primary/20 rounded-3xl p-10 md:p-14 text-center max-w-4xl mx-auto"
        >
          <h2 className="text-3xl font-bold mb-4">Ready to get organized?</h2>
          <p className="text-lg text-muted-foreground mb-8">Join thousands of job seekers who manage their search with Gohyred.</p>
          <button
            type="button"
            onClick={handleCtaClick}
            className="inline-flex items-center gap-2 px-8 py-4 rounded-full bg-primary text-white font-semibold hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            Start Tracking Free <ArrowRight className="w-5 h-5" />
          </button>
        </motion.div>
      </div>

      <AuthRequiredModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        redirectUrl="/jobs/saved"
      />
    </div>
  );
}
