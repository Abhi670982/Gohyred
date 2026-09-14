'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/badge';

const FAQS = [
  {
    question: "How does the AI matching work?",
    answer: "Our AI engine analyzes your resume's skills, experience, and domain, then cross-references them against thousands of active job listings across multiple platforms to find the perfect match."
  },
  {
    question: "Is Gohyred really free?",
    answer: "Yes! We offer a generous free tier that gives you access to basic job matching, resume uploads, jobs saves upto 20. You only pay when you want to unlock advanced features like unlimited matches, Job visits: upto 200–250 job visits per day, Resume uploads: 5–7 per week, Resume analysis: 5–7 per week"
  },
  {
    question: "Can I use Gohyred if I'm not in tech?",
    answer: "Absolutely. While we excel at tech roles, our AI is trained on a vast array of industries including finance, marketing, healthcare, design, and more."
  },
  {
    question: "How often are new jobs added?",
    answer: "Our platform syncs continuously with major job boards and company career pages, meaning new opportunities are surfaced in real-time as soon as they're posted."
  },
  {
    question: "What is Startup Radar and how does it help my job search?",
    answer: "Startup Radar is Gohyred's interactive ecosystem discovery tool. It maps fast-growing startups across major technology hubs (starting with Delhi NCR — Gurugram Cyber City, Noida Sector 62, South Delhi, Okhla) and lets you filter by funding stage (Bootstrapped to Series C+), industry, and live hiring openings so you can discover and apply directly to emerging companies."
  },
  {
    question: "Can I cancel my Pro subscription at any time?",
    answer: "Yes, you can manage or cancel your subscription at any time from your billing dashboard. There are no long-term contracts unless you explicitly choose the annual plan."
  }
];

function FAQItem({ question, answer, delay }: { question: string, answer: string, delay: number }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay }}
      className="border border-border/50 bg-background/50 backdrop-blur-sm rounded-2xl overflow-hidden hover:border-primary/30 transition-colors"
    >
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between w-full p-6 text-left focus:outline-none"
      >
        <span className="font-semibold text-lg">{question}</span>
        <div className={`flex-shrink-0 ml-4 transition-transform duration-300 ${isOpen ? 'rotate-45' : ''}`}>
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M7 1L7 13M13 7L1 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </button>
      <motion.div
        initial={false}
        animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
        transition={{ duration: 0.3, ease: "easeInOut" }}
        className="overflow-hidden"
      >
        <div className="p-6 pt-0 text-muted-foreground leading-relaxed">
          {answer}
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function FaqSection() {
  return (
    <section id="faq" className="py-28 px-4 relative">
      <div className="max-w-4xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
            FAQ
          </Badge>
          <h2 className="text-3xl md:text-4xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Got questions? We've got answers
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed">Everything you need to know about Gohyred and how it works.</p>
        </div>

        <div className="flex flex-col gap-4">
          {FAQS.map((faq, i) => (
            <FAQItem key={i} question={faq.question} answer={faq.answer} delay={i * 0.1} />
          ))}
        </div>
      </div>
    </section>
  );
}
