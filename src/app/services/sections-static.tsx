import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  AppWindow,
  Bot,
  Check,
  Code2,
  Globe,
  Lightbulb,
  Palette,
  PenTool,
  Rocket,
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";
import { GohyredLogo } from "@/components/ui/gohyred-logo";
import type { ServicesStats } from "@/lib/services";
import { SectionHeading } from "./section-heading";

/* ── Header ──────────────────────────────────────────────────────────────── */

export function ServicesHeader() {
  return (
    <header className="sticky top-0 z-40 glass border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <GohyredLogo href="/" size="md" />
        <nav aria-label="Services page" className="hidden md:flex items-center gap-8 text-sm font-medium text-muted-foreground">
          <a href="#services" className="hover:text-foreground transition-colors">Services</a>
          <a href="#process" className="hover:text-foreground transition-colors">Process</a>
          <a href="#work" className="hover:text-foreground transition-colors">Work</a>
          {/* Temporarily hidden while Our Team section is hidden */}
          {/* <a href="#team" className="hover:text-foreground transition-colors">Team</a> */}
        </nav>
        <Link
          href="/services/contact"
          className="btn-touch inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
        >
          Start a Project
        </Link>
      </div>
    </header>
  );
}

/* ── Hero ────────────────────────────────────────────────────────────────── */

export function ServicesHero() {
  return (
    <section className="relative overflow-hidden gradient-hero border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 grid lg:grid-cols-2 gap-8 lg:gap-12 items-center min-h-[calc(100vh-4rem)] lg:min-h-[auto]">
        {/* Copy */}
        <div className="animate-hero-fade-in z-10 flex flex-col justify-center h-full">
          <div className="inline-flex self-start items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary mb-6">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Software &amp; Product Development
          </div>
          <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-foreground leading-[1.1] mb-6">
            We Build Digital Products{" "}
            <span className="gradient-brand-text">That Move Your Business Forward</span>
          </h1>
          <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-xl mb-8">
            Gohyred is a product engineering studio. We design, build, and ship
            websites, web applications, and AI-powered solutions for ambitious
            teams — from first prototype to production launch.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 mb-8">
            <Link
              href="/services/contact"
              className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
            >
              Start Conversation <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <a
              href="#work"
              className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-6 py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
            >
              See Our Work
            </a>
          </div>
          {/* Supporting feature indicators */}
          <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-muted-foreground">
            {["Dedicated product team", "Transparent process", "Post-launch support"].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-primary" aria-hidden="true" /> {item}
              </li>
            ))}
          </ul>
        </div>

        {/* Hero Image */}
        <div className="relative w-full flex items-center justify-center animate-hero-fade-in order-first lg:order-last mb-8 lg:mb-0" aria-hidden="true">
          <div className="relative w-full max-w-[700px] lg:max-w-[130%] lg:-mr-[20%] hover:-translate-y-2 transition-transform duration-700 ease-out">
            <Image
              src="/images/services-hero.png"
              alt="Gohyred Product Development Services"
              width={1200}
              height={900}
              className="w-full h-auto object-contain"
              priority
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Trust / capability stats (dynamic values via props) ────────────────── */

export function ServicesStatsBand({ stats }: { stats: ServicesStats }) {
  const items = [];
  if (stats.projectsDelivered > 0) items.push({ value: `${stats.projectsDelivered}+`, label: "Projects Delivered" });
  // Temporarily hidden while Our Team section is hidden
  // if (stats.teamMembers > 0) items.push({ value: `${stats.teamMembers}`, label: "Team Members" });
  if (stats.clientFeedback > 0) items.push({ value: `${stats.clientFeedback}%`, label: "Client Feedback" });
  
  if (items.length > 0) {
    items.push({ value: "End-to-End", label: "Support" });
  }

  if (items.length === 0) return null;

  return (
    <section aria-label="Gohyred by the numbers" className="border-b border-border/60 bg-card/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-2 lg:grid-cols-4 gap-8">
        {items.map((item) => (
          <div key={item.label} className="text-center">
            <p className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground stat-number">
              {item.value}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{item.label}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── Our Services (static, approved content) ────────────────────────────── */

export const SERVICES = [
  {
    icon: Globe,
    title: "Website Development",
    description: "Fast, modern, conversion-focused websites that represent your brand and work on every device.",
    bullets: ["Marketing & business sites", "SEO-ready builds", "Performance-first"],
  },
  {
    icon: AppWindow,
    title: "Web Application Development",
    description: "Custom web applications and internal tools built to scale with your operations.",
    bullets: ["Dashboards & portals", "APIs & integrations", "Scalable architecture"],
  },
  {
    icon: Bot,
    title: "AI & Automation Solutions",
    description: "Practical AI features and workflow automation that cut manual work and unlock insight.",
    bullets: ["AI assistants & chatbots", "Document intelligence", "Process automation"],
  },
  {
    icon: Palette,
    title: "UI/UX Design",
    description: "Clean, intuitive interfaces designed around your users and your business goals.",
    bullets: ["Product design", "Design systems", "Prototyping & testing"],
  },
  {
    icon: Wrench,
    title: "Maintenance & Support",
    description: "Reliable ongoing care for your product — monitoring, fixes, and continuous improvement.",
    bullets: ["Monitoring & SLAs", "Security updates", "Feature iterations"],
  },
  {
    icon: Lightbulb,
    title: "Consulting & Roadmaps",
    description: "Technology guidance from engineers who ship — scope, stack, and a plan you can trust.",
    bullets: ["Architecture reviews", "MVP scoping", "Team enablement"],
  },
];

export function ServicesOffered() {
  return (
    <section id="services" className="scroll-mt-20 border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <SectionHeading
          eyebrow="What We Do"
          title="Our Services"
          description="Everything you need to take a product from idea to launch — under one roof."
        />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {SERVICES.map((service) => (
            <div
              key={service.title}
              className="card-premium card-hover rounded-2xl p-6 flex flex-col"
            >
              <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-4">
                <service.icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="text-base font-bold text-foreground">{service.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                {service.description}
              </p>
              <ul className="mt-4 space-y-1.5">
                {service.bullets.map((bullet) => (
                  <li key={bullet} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    {bullet}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Our Process (static, approved content) ─────────────────────────────── */

const PROCESS_STEPS = [
  {
    icon: Lightbulb,
    step: "1",
    title: "Discuss Your Idea",
    description: "A focused conversation about your goals, users, and constraints. We help you shape the idea into a clear, buildable product direction.",
  },
  {
    icon: PenTool,
    step: "2",
    title: "Planning & Proposal",
    description: "You receive a concrete plan — scope, timeline, tech stack, and transparent pricing — so there are no surprises later.",
  },
  {
    icon: Code2,
    step: "3",
    title: "Design & Development",
    description: "We design and build in tight iterations, sharing progress continuously so you always know where things stand.",
  },
  {
    icon: Rocket,
    step: "4",
    title: "Review & Launch",
    description: "Together we review, refine, and ship. After launch we stay on for monitoring, support, and improvements.",
  },
];

export function ServicesProcess() {
  return (
    <section id="process" className="scroll-mt-20 border-b border-border/60 bg-card/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <SectionHeading
          eyebrow="How We Work"
          title="Our Process"
          description="A simple, proven path from idea to a shipped product."
        />
        <ol className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {PROCESS_STEPS.map((step) => (
            <li key={step.step} className="relative rounded-2xl border border-border bg-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <step.icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <span className="text-3xl font-extrabold text-primary/15 font-display" aria-hidden="true">
                  {step.step}
                </span>
              </div>
              <h3 className="text-base font-bold text-foreground">{step.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── Final CTA ──────────────────────────────────────────────────────────── */

export function ServicesFinalCta() {
  return (
    <section id="contact" className="scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="rounded-3xl border border-border bg-card px-6 py-14 sm:px-12 text-center relative overflow-hidden">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "radial-gradient(ellipse 60% 80% at 50% 0%, oklch(0.53 0.24 258 / 0.08) 0%, transparent 70%)",
            }}
            aria-hidden="true"
          />
          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary mb-5">
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              Let&apos;s build together
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground max-w-2xl mx-auto">
              Have a product idea? Let&apos;s turn it into reality.
            </h2>
            <p className="mt-4 text-muted-foreground max-w-xl mx-auto leading-relaxed">
              Tell us about your project — we&apos;ll get back to you within one
              business day with next steps and a clear plan.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row justify-center gap-3">
              <Link
                href="/services/contact"
                className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
              >
                Start Conversation <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                href="/"
                className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-transparent px-6 py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
              >
                Explore Gohyred Jobs Platform
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
