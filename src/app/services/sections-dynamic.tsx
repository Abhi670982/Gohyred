import { Quote, ExternalLink } from "lucide-react";
import {
  getPublicServicesProjects,
  getPublicServicesTestimonials,
  type PublicServicesProject,
  type PublicServicesTestimonial,
} from "@/lib/services";
import { TeamMemberCard } from "@/components/team/team-member-card";
import { getPublicTeamMembers } from "@/lib/about-team";
import { SectionHeading } from "./section-heading";

/**
 * Dynamic Services sections — ALL data comes from the Services CMS /
 * existing TeamMember source. Nothing here is hardcoded: when the CMS is
 * empty each section renders its graceful empty state (never fake content).
 */

/* ── Our Work (admin-managed projects) ──────────────────────────────────── */

function ProjectCard({ project }: { project: PublicServicesProject }) {
  const href = project.projectUrl ?? undefined;
  const media = (
    <div className="aspect-[16/10] w-full overflow-hidden rounded-t-2xl border-b border-border/60 bg-muted">
      {project.imageUrl ? (
        <img
          src={project.imageUrl}
          alt={`${project.title} screenshot`}
          loading="lazy"
          className="w-full h-full object-cover"
        />
      ) : (
        /* Clean neutral fallback — no fake screenshots */
        <div className="w-full h-full flex items-center justify-center bg-muted">
          <span className="text-lg font-bold text-muted-foreground/50 font-display" aria-hidden="true">
            {project.title}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div className="card-premium rounded-2xl overflow-hidden flex flex-col h-full">
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="block focus-ring"
          aria-label={`Open ${project.title}`}
        >
          {media}
        </a>
      ) : (
        media
      )}
      <div className="p-5 flex flex-col flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-bold text-foreground">{project.title}</h3>
          {href && (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1 rounded-md text-muted-foreground/60 hover:text-primary transition-colors shrink-0"
              aria-label={`Open ${project.title} in a new tab`}
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>
        {project.description && (
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            {project.description}
          </p>
        )}
        {project.technologies.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-1.5 mt-auto pt-2">
            {project.technologies.map((tech) => (
              <li
                key={tech}
                className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground border border-border/60"
              >
                {tech}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export async function OurWork() {
  const projects = await getPublicServicesProjects();

  return (
    <section id="work" className="scroll-mt-20 border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <SectionHeading
          eyebrow="Portfolio"
          title="Our Work"
          description="A selection of products we've designed, built, and shipped for our clients."
        />
        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/40 py-14 text-center">
            <p className="text-sm font-medium text-foreground">No projects published yet.</p>
            <p className="text-xs text-muted-foreground mt-1">
              Check back soon — case studies are on the way.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ── Our Team (reuses the existing AboutTeamMember source) ──────────────── */

export async function ServicesTeam() {
  const members = await getPublicTeamMembers();

  if (members.length === 0) return null;

  return (
    <section id="team" className="scroll-mt-20 border-b border-border/60 bg-card/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <SectionHeading
          eyebrow="Who You Work With"
          title="Our Team"
          description="The engineers and designers behind Gohyred-built products."
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {members.map((member) => (
            <TeamMemberCard key={member.id} member={member} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Client Feedback (admin-managed testimonials) ───────────────────────── */

function TestimonialCard({ item }: { item: PublicServicesTestimonial }) {
  const initials = item.clientName.charAt(0).toUpperCase();

  return (
    <figure className="card-premium rounded-2xl p-6 flex flex-col h-full">
      <Quote className="w-6 h-6 text-primary/40 mb-4" aria-hidden="true" />
      <blockquote className="text-sm text-foreground leading-relaxed flex-1">
        &ldquo;{item.quote}&rdquo;
      </blockquote>
      <figcaption className="mt-5 pt-4 border-t border-border/40 flex items-center gap-3">
        {item.avatarUrl ? (
          <img
            src={item.avatarUrl}
            alt={item.clientName}
            loading="lazy"
            className="w-10 h-10 rounded-full object-cover ring-1 ring-border/60"
          />
        ) : (
          <div
            className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center"
            aria-hidden="true"
          >
            {initials}
          </div>
        )}
        <div className="min-w-0">
          <p className="text-sm font-bold text-foreground truncate">{item.clientName}</p>
          {(item.clientRole || item.company) && (
            <p className="text-xs text-muted-foreground truncate">
              {[item.clientRole, item.company].filter(Boolean).join(", ")}
            </p>
          )}
        </div>
      </figcaption>
    </figure>
  );
}

export async function ClientFeedback() {
  const testimonials = await getPublicServicesTestimonials();

  return (
    <section id="feedback" className="scroll-mt-20 border-b border-border/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <SectionHeading
          eyebrow="Testimonials"
          title="Client Feedback"
          description="What the people we build for say about working with us."
        />
        {testimonials.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/40 py-14 text-center">
            <p className="text-sm font-medium text-foreground">No client feedback available yet.</p>
            <p className="text-xs text-muted-foreground mt-1">
              We let our work do the talking until then.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {testimonials.map((item) => (
              <TestimonialCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
