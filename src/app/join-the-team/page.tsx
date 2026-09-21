import type { Metadata } from "next";
import { Rocket, Users, TrendingUp, UsersRound } from "lucide-react";
import JoinTheTeamForm from "./join-the-team-form";

export const metadata: Metadata = {
  title: "Join Our Team | Gohyred",
  description:
    "Build the future of job search. Join Gohyred and help make career discovery simpler, smarter and more accessible.",
};

export default function JoinTheTeamPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50/70 via-white to-white dark:from-[#0b1220] dark:via-[#09090b] dark:to-[#09090b]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        {/* ── Hero ── */}
        <header className="text-center mb-12 sm:mb-16">
          <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary text-[11px] font-bold tracking-[0.18em] uppercase">
            <UsersRound className="w-3.5 h-3.5" />
            Careers at Gohyred
          </span>
          <h1 className="mt-5 text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground font-display">
            Build the Future of{' '}
            <span className="bg-clip-text text-transparent bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600">
              Job Search
            </span>
          </h1>
          <p className="mt-4 text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            Join Gohyred and help make career discovery simpler, smarter and more
            accessible for job seekers everywhere.
          </p>
        </header>

        {/* ── Why build with Gohyred ── */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-12 sm:mb-16">
          {[
            {
              icon: Rocket,
              title: "Real impact",
              body: "Ship products used by thousands of job seekers every day.",
            },
            {
              icon: Users,
              title: "Small, senior team",
              body: "Own meaningful work end-to-end alongside experienced builders.",
            },
            {
              icon: TrendingUp,
              title: "Grow fast",
              body: "Learn modern AI, search and platform engineering hands-on.",
            },
          ].map((perk) => (
            <div
              key={perk.title}
              className="rounded-2xl border border-border/60 bg-white/70 dark:bg-card/40 shadow-sm p-5"
            >
              <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3">
                <perk.icon className="w-[18px] h-[18px]" />
              </div>
              <h3 className="text-sm font-bold text-foreground font-display mb-1">{perk.title}</h3>
              <p className="text-[13px] text-muted-foreground leading-relaxed">{perk.body}</p>
            </div>
          ))}
        </section>

        <JoinTheTeamForm />
      </div>
    </div>
  );
}