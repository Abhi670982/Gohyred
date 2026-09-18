import Link from "next/link";
import { Mail, Globe } from "lucide-react";
import { getPublicTeamMembers, type PublicTeamMember } from "@/lib/about-team";

/* Brand icons (lucide-react no longer ships brand glyphs) — inline SVG paths. */
function LinkedInIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.36V9h3.41v1.56h.05c.47-.9 1.63-1.85 3.36-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45z" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.64 7.58H.47l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93zm-1.29 19.5h2.04L6.49 3.24H4.3l13.31 17.41z" />
    </svg>
  );
}

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 .3a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.49 5.92.43.38.82 1.11.82 2.24v3.32c0 .32.21.7.82.58A12 12 0 0 0 12 .3z" />
    </svg>
  );
}

/**
 * Public "Meet the Team" section for the About page.
 * Renders ONLY the public-safe fields returned by getPublicTeamMembers()
 * (no admin metadata, timestamps, or inactive members).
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
          <TeamCard key={member.id} member={member} socialIconClass={socialIconClass} />
        ))}
      </div>
    </section>
  );
}

function TeamCard({
  member,
  socialIconClass,
}: {
  member: PublicTeamMember;
  socialIconClass: string;
}) {
  const hasSocials =
    Boolean(member.linkedinUrl) ||
    Boolean(member.twitterUrl) ||
    Boolean(member.githubUrl) ||
    Boolean(member.email) ||
    Boolean(member.otherUrl);

  return (
    <div className="group bg-card dark:bg-card/20 border border-border/60 dark:border-border/40 rounded-2xl p-5 text-center transition-shadow hover:shadow-md">
      {member.photoUrl ? (
        <img
          src={member.photoUrl}
          alt={member.name}
          loading="lazy"
          className="w-20 h-20 rounded-full object-cover mx-auto mb-4 ring-2 ring-border/60 group-hover:ring-primary/40 transition-all"
        />
      ) : (
        <div className="w-20 h-20 rounded-full bg-primary/10 text-primary font-bold text-2xl flex items-center justify-center mx-auto mb-4">
          {member.name.charAt(0).toUpperCase()}
        </div>
      )}

      <h3 className="text-sm font-bold text-foreground">{member.name}</h3>
      {member.badge && (
        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/25">
          {member.badge}
        </span>
      )}
      <p className={`text-xs text-primary font-medium ${member.badge ? 'mt-1.5' : 'mt-0.5'}`}>
        {member.role}
      </p>
      {member.description && (
        <p className="text-xs text-muted-foreground leading-relaxed mt-2 line-clamp-3">
          {member.description}
        </p>
      )}

      {hasSocials && (
        <div className="flex items-center justify-center gap-1 mt-4 pt-3 border-t border-border/40">
          {member.linkedinUrl && (
            <Link
              href={member.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${member.name} on LinkedIn`}
              className={`p-1.5 ${socialIconClass}`}
            >
              <LinkedInIcon className="w-4 h-4" />
            </Link>
          )}
          {member.twitterUrl && (
            <Link
              href={member.twitterUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${member.name} on X`}
              className={`p-1.5 ${socialIconClass}`}
            >
              <XIcon className="w-4 h-4" />
            </Link>
          )}
          {member.githubUrl && (
            <Link
              href={member.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${member.name} on GitHub`}
              className={`p-1.5 ${socialIconClass}`}
            >
              <GitHubIcon className="w-4 h-4" />
            </Link>
          )}
          {member.email && (
            <a
              href={member.email}
              aria-label={`Email ${member.name}`}
              className={`p-1.5 ${socialIconClass}`}
            >
              <Mail className="w-4 h-4" />
            </a>
          )}
          {member.otherUrl && (
            <Link
              href={member.otherUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${member.name}'s website`}
              className={`p-1.5 ${socialIconClass}`}
            >
              <Globe className="w-4 h-4" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
