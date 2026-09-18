import { Metadata } from 'next';
import AboutContent from './about-content';
import TeamSection from './team-section';

export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'About Us | Gohyred',
  description: 'Learn more about Gohyred, our mission, and why we are the best platform for job discovery.',
};

export const revalidate = 60;

export default async function AboutUsPage() {
  // Team data is fetched on the server and passed as a rendered slot —
  // the client component never polls or re-fetches it.
  const teamSection = await TeamSection();

  return <AboutContent teamSection={teamSection} />;
}
