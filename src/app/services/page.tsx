import type { Metadata } from "next";
import {
  ServicesHeader,
  ServicesHero,
  ServicesStatsBand,
  ServicesOffered,
  ServicesProcess,
  ServicesFinalCta,
} from "./sections-static";
// Temporarily hidden — uncomment ServicesTeam to restore the "Our Team" section
import { OurWork, /* ServicesTeam, */ ClientFeedback } from "./sections-dynamic";
import { getServicesStats } from "@/lib/services";

export const metadata: Metadata = {
  title: "Gohyred Services — Digital Product Development",
  description:
    "Websites, web applications, AI solutions, UI/UX design, and custom digital products built by the Gohyred team.",
  alternates: { canonical: "/services" },
};

export const revalidate = 60;

/**
 * Public Gohyred Services page — https://www.gohyred.com/services
 *
 * Deliberately standalone (own header/footer, NO site navbar/sidebar):
 * it is a direct-visit page for prospective clients and must not alter
 * the job-seeker product's navigation or information architecture.
 *
 * Data flow (server-side, cached, bounded — see src/lib/services.ts):
 *   Stats          → ServicesSettings (admin) + AboutTeamMember (derived)
 *   Our Work       → ServicesProject (admin-managed, isPublished only)
 *   Our Team       → AboutTeamMember (existing single source of truth)
 *   Client Feedback → ServicesTestimonial (admin-managed, isPublished only)
 */
export default async function ServicesPage() {
  // ONE cached multi-source read; everything renders server-side with no
  // client polling, refetch loops, or extra API requests.
  const stats = await getServicesStats();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <ServicesHeader />
      <main className="flex-1">
        <ServicesHero />
        <ServicesStatsBand stats={stats} />
        <ServicesOffered />
        <ServicesProcess />
        <OurWork />
        {/* Temporarily hidden — uncomment to restore the "Our Team" section and team members */}
        {/* <ServicesTeam /> */}
        <ClientFeedback />
        <ServicesFinalCta />
      </main>
      <footer className="border-t border-border/60 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-sm text-muted-foreground">
          © {new Date().getFullYear()} Gohyred. Built by the Gohyred product team.
        </div>
      </footer>
    </div>
  );
}
