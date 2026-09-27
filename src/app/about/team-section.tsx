import { getPublicTeamMembers } from "@/lib/about-team";
import { TeamMemberCard } from "@/components/team/team-member-card";

/**
 * Public "Meet the Team" section for the About page.
 * Renders ONLY the public-safe fields returned by getPublicTeamMembers()
 * (no admin metadata, timestamps, or inactive members).
 *
 * The card itself is the shared TeamMemberCard component
 * (src/components/team/team-member-card.tsx) — also used by Services →
 * "Our Team" — so both pages always render identical, authoritative data.
 */
export default async function TeamSection() {
  const members = await getPublicTeamMembers();

  if (members.length === 0) return null;

  const socialIconClass =
    "text-muted-foreground/70 transition-colors hover:text-primary";

  return (
    <section aria-label="Meet the team">
      <div className="flex items-center gap-2 mb-4">
        <span className="w-2 h-2 rounded-full bg-primary" />
        <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">
          Our Team
        </span>
      </div>
      <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground mb-1 font-display">
        Meet the Team
      </h2>
      <p className="text-muted-foreground text-sm mb-8">
        The people behind Gohyred.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {members.map((member) => (
          <TeamMemberCard
            key={member.id}
            member={member}
            socialIconClass={socialIconClass}
          />
        ))}
      </div>
    </section>
  );
}
