'use client';

import {
  Search,
  Clock,
  Database,
  MonitorSmartphone,
  GraduationCap,
  ShieldCheck,
  Layers,
  Sparkles,
  Award,
  TrendingUp,
  History,
  BarChart3
} from 'lucide-react';
import { motion, type Variants } from 'framer-motion';

export default function AboutContent() {
  const whyChooseUs = [
    {
      title: 'Unified Search',
      description: 'Search jobs from multiple platforms in one place.',
      icon: Search,
    },
    {
      title: 'Time Saving',
      description: 'Save time with a unified job search experience.',
      icon: Clock,
    },
    {
      title: 'Vast Opportunities',
      description: 'Access thousands of updated job opportunities.',
      icon: Database,
    },
    {
      title: 'Modern Interface',
      description: 'Clean, fast, and responsive interface.',
      icon: MonitorSmartphone,
    },
    {
      title: 'For Everyone',
      description: 'Designed for students, freshers, and experienced professionals.',
      icon: GraduationCap,
    },
    {
      title: 'Trusted Platform',
      description: 'Reliable and verified job listings you can trust.',
      icon: ShieldCheck,
    },
  ];

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.04,
      },
    },
  };

  const itemVariants: Variants = {
    hidden: { y: 8, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: {
        duration: 0.25,
        ease: 'easeOut' as any,
      },
    },
  };

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className="min-h-screen pt-24 pb-16"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        
        {/* Hero Section */}
        <motion.div variants={itemVariants} className="text-center mb-20 mt-10">
          <h1 className="text-5xl md:text-6xl font-bold mb-6 tracking-tight" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            About <span className="text-primary">Gohyred</span>
          </h1>
          <p className="text-xl md:text-2xl text-foreground font-semibold mb-8" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Your Career Journey Starts With One Search
          </p>
          <div className="text-muted-foreground text-lg max-w-3xl mx-auto leading-relaxed text-center">
            <p>
              Gohyred was built to solve a problem every job seeker knows too well: opportunities scattered across dozens of different websites, each with its own login, format, and search filters. We believe finding your next role shouldn't mean juggling ten browser tabs ΓÇö it should take one search.
            </p>
          </div>
        </motion.div>

        {/* What We Do */}
        <motion.div variants={itemVariants} className="mb-20">
          <h2 className="text-3xl font-bold mb-10 text-center" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            What We Do
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80 dark:border-border/50 rounded-3xl p-8 hover:border-primary/30 dark:hover:border-primary/30 transition-all duration-300 shadow-sm flex flex-col justify-between">
              <div>
                <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-6 text-primary">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Unified Job Search</h3>
                <p className="text-muted-foreground leading-relaxed text-left">
                  Our platform brings together real-time job listings from LinkedIn, Indeed, Internshala, Wellfound, Naukri, Foundit, Glassdoor, and hundreds of company career pages into a single, unified search experience.
                </p>
              </div>
            </div>
            
            <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80 dark:border-border/50 rounded-3xl p-8 hover:border-primary/30 dark:hover:border-primary/30 transition-all duration-300 shadow-sm flex flex-col justify-between">
              <div>
                <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-6 text-primary">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>AI Resume Matching</h3>
                <p className="text-muted-foreground leading-relaxed text-left">
                  Using AI, Gohyred parses your resume the moment you upload it ΓÇö automatically extracting your skills, experience, and project history to build a complete professional profile. From there, our matching engine compares your profile against thousands of live openings and calculates a precise compatibility score for each one, so you know exactly where you stand before you apply.
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Who It's For */}
        <motion.div variants={itemVariants} className="mb-20">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Who It's For
            </h2>
            <p className="text-muted-foreground text-lg">
              We designed Gohyred for everyone:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <GraduationCap className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Students</h3>
              <p className="text-muted-foreground text-sm">
                Exploring their first internship.
              </p>
            </div>

            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <Award className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Recent Graduates</h3>
              <p className="text-muted-foreground text-sm">
                Entering the workforce.
              </p>
            </div>

            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <TrendingUp className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Experienced Professionals</h3>
              <p className="text-muted-foreground text-sm">
                Looking for their next big move.
              </p>
            </div>
          </div>

          <p className="text-muted-foreground text-base max-w-3xl mx-auto text-center leading-relaxed">
            Whether you're in tech, finance, marketing, healthcare, design, or any other industry, our AI is trained to understand your field and surface roles that genuinely fit your background.
          </p>
        </motion.div>

        {/* Beyond Search */}
        <motion.div variants={itemVariants} className="mb-20">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Beyond Search
            </h2>
            <p className="text-muted-foreground text-lg">
              Gohyred gives you tools to manage your entire job hunt:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <History className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Visited Jobs Tracking</h3>
              <p className="text-muted-foreground text-sm">
                Keep tabs on roles you've explored.
              </p>
            </div>

            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <BarChart3 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Dashboard Analytics</h3>
              <p className="text-muted-foreground text-sm">
                Visualize your search activity over time.
              </p>
            </div>

            <div className="bg-card dark:bg-card/20 border border-border/70 dark:border-border/50 rounded-2xl p-6 hover:bg-slate-50 dark:hover:bg-card/30 hover:border-primary/30 dark:hover:border-primary/20 transition-all duration-300 flex flex-col items-center text-center">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>ATS Resume Optimization</h3>
              <p className="text-muted-foreground text-sm">
                Help your application pass automated screening systems and land in front of real recruiters.
              </p>
            </div>
          </div>
        </motion.div>

        {/* Mission & Vision Cards */}
        <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-20">
          <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80 dark:border-border/50 rounded-3xl p-10 hover:border-primary/30 dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
            <h2 className="text-3xl font-bold mb-4 gradient-brand-text inline-block" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Our Mission</h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              To simplify the job search process by bringing trusted, verified opportunities from multiple sources into one reliable platform.
            </p>
          </div>
          <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80 dark:border-border/50 rounded-3xl p-10 hover:border-primary/30 dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
            <h2 className="text-3xl font-bold mb-4 gradient-brand-text inline-block" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Our Vision</h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              To become the most trusted destination for job discovery worldwide, known for a search experience that's fast, intelligent, and genuinely built around the people using it.
            </p>
          </div>
        </motion.div>


        {/* Why Choose Us */}
        <div className="mb-24">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Why Choose Gohyred?
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {whyChooseUs.map((item, index) => (
              <div key={index} className="bg-card/20 border border-border/50 rounded-2xl p-6 flex flex-col items-center text-center hover:bg-card/40 transition-colors">
                <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4 text-primary">
                  <item.icon className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-semibold mb-2">{item.title}</h3>
                <p className="text-muted-foreground text-sm">{item.description}</p>
              </div>
            ))}
          </div>
        </div>

      </div>
    </motion.div>
  );
}
