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
  Sparkles,
  Users,
  Wrench,
} from "lucide-react";
import { GohyredLogo } from "@/components/ui/gohyred-logo";
import type { ServicesStats } from "@/lib/services";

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
          <a href="#team" className="hover:text-foreground transition-colors">Team</a>
        </nav>
        <a
          href="#contact"
          className="btn-touch inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
        >
          Start a Project
        </a>
      </div>
    </header>
  );
}

/* ── Hero ────────────────────────────────────────────────────────────────── */

export function ServicesHero() {
  return (
    <section className="relative overflow-hidden gradient-hero border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 lg:py-24 grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
        {/* Copy */}
        <div className="animate-hero-fade-in">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/5 px-3 py-1 text-xs font-semibold text-primary mb-6">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            Software &amp; Product Development
          </div>
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-foreground leading-[1.08]">
            We Build Digital Products{" "}
            <span className="gradient-brand-text">That Move Your Business Forward</span>
          </h1>
          <p className="mt-6 text-lg text-muted-foreground leading-relaxed max-w-xl">
            Gohyred is a product engineering studio. We design, build, and ship
            websites, web applications, and AI-powered solutions for ambitious
            teams — from first prototype to production launch.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <a
              href="#contact"
              className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
            >
              Start Your Project <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
            <a
              href="#work"
              className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-6 py-3 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
            >
              See Our Work
            </a>
          </div>
          {/* Supporting feature indicators */}
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {["Dedicated product team", "Transparent process", "Post-launch support"].map((item) => (
              <li key={item} className="inline-flex items-center gap-1.5">
                <Check className="w-4 h-4 text-primary" aria-hidden="true" /> {item}
              </li>
            ))}
          </ul>
        </div>

        {/* CSS product composition — restrained device mockup, brand colors only */}
        <div className="relative hidden lg:block animate-hero-fade-in" aria-hidden="true">
          <div className="relative mx-auto max-w-lg">
            {/* Main browser window */}
            <div className="rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
              <div className="flex items-center gap-1.5 border-b border-border/70 px-4 py-3 bg-muted/50">
                <span className="w-2.5 h-2.5 rounded-full bg-border" />
                <span className="w-2.5 h-2.5 rounded-full bg-border" />
                <span className="w-2.5 h-2.5 rounded-full bg-border" />
                <span className="ml-3 flex-1 rounded-md bg-background border border-border/60 px-3 py-1 text-[10px] text-muted-foreground">
                  your-product.com
                </span>
              </div>
              <div className="p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="h-3 w-28 rounded bg-foreground/10" />
                  <div className="h-7 w-20 rounded-lg bg-primary" />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-border/70 p-3 space-y-2">
                    <div className="h-8 w-8 rounded-lg bg-primary/15" />
                    <div className="h-2 w-full rounded bg-foreground/10" />
                    <div className="h-2 w-2/3 rounded bg-foreground/10" />
                  </div>
                  <div className="rounded-xl border border-border/70 p-3 space-y-2">
                    <div className="h-8 w-8 rounded-lg bg-primary/25" />
                    <div className="h-2 w-full rounded bg-foreground/10" />
                    <div className="h-2 w-2/3 rounded bg-foreground/10" />
                  </div>
                  <div className="rounded-xl border border-border/70 p-3 space-y-2">
                    <div className="h-8 w-8 rounded-lg bg-primary/10" />
                    <div className="h-2 w-full rounded bg-foreground/10" />
                    <div className="h-2 w-2/3 rounded bg-foreground/10" />
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 p-3">
                  <div className="flex items-end gap-1.5 h-16">
                    {[35, 55, 40, 70, 52, 85, 64, 95].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-t bg-primary/70"
                        style={{ height: `${h}%`, opacity: 0.35 + (h / 100) * 0.65 }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
            {/* Floating companion card */}
            <div className="absolute -bottom-8 -left-10 w-52 rounded-2xl border border-border bg-card shadow-xl p-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/15 flex items-center justify-center">
                  <Bot className="w-5 h-5 text-primary" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2 w-20 rounded bg-foreground/15" />
                  <div className="h-2 w-14 rounded bg-foreground/10" />
                </div>
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="h-2 w-full rounded bg-foreground/10" />
                <div className="h-2 w-3/4 rounded bg-foreground/10" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Trust / capability stats (dynamic values via props) ────────────────── */

export function ServicesStatsBand({ stats }: { stats: ServicesStats }) {
  const items = [
    { value: `${stats.projectsDelivered}+`, label: "Projects Delivered" },
    { value: `${stats.teamMembers}`, label: "Team Members" },
    { value: `${stats.clientFeedback}%`, label: "Client Feedback" },
    { value: "End-to-End", label: "Support" },
  ];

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

/* ── Section heading helper ──────────────────────────────────────────────── */

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="max-w-2xl mb-12">
      <div className="flex items-center gap-2 mb-3">
        <span className="w-2 h-2 rounded-full bg-primary" />
        <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">{eyebrow}</span>
      </div>
      <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">{title}</h2>
      {description && (
        <p className="mt-3 text-muted-foreground leading-relaxed">{description}</p>
      )}
    </div>
  );
}

/* ── Our Services (static, approved content) ────────────────────────────── */

const SERVICES = [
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
                <service.icon className="w-5.5 h-5.5" aria-hidden="true" />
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
                  <step.icon className="w-5.5 h-5.5" aria-hidden="true" />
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
              <a
                href="mailto:akchauhan1172@gmail.com?subject=Project%20Inquiry%20—%20Gohyred%20Services"
                className="btn-touch inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
              >
                Start a Conversation <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </a>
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
