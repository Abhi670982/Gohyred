import { Metadata } from 'next';
import AboutContent from './about-content';
// Temporarily hidden — uncomment to restore the "Meet the Team" section
// import TeamSection from './team-section';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'About Us | Gohyred',
  description: 'Learn more about Gohyred, our mission, and why we are the best platform for job discovery.',
};

export const revalidate = 60;

export default async function AboutUsPage() {
  // Temporarily hidden — uncomment the line below (and pass teamSection={teamSection})
  // to restore the "Meet the Team" section and all team members.
  // const teamSection = await TeamSection();

  return <AboutContent teamSection={null} />;
}
