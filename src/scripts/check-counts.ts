import { prisma } from '../lib/prisma.js';

async function main() {
  const totalJobs = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });

  const companyCareerJobs = await prisma.job.count({
    where: {
      OR: [
        { sourceCategory: 'COMPANY_CAREER' },
        { source: { in: ['careers', 'company_career'] } }
      ]
    }
  });

  const portalJobs = await prisma.job.count({
    where: {
      AND: [
        { sourceCategory: { not: 'COMPANY_CAREER' } },
        { source: { notIn: ['careers', 'company_career'] } }
      ]
    }
  });

  console.log('=== DATABASE JOB COUNTS ===');
  console.log('Total Jobs in DB:', totalJobs);
  console.log('Total Active Jobs:', activeJobs);
  console.log('Company Career Jobs:', companyCareerJobs);
  console.log('Live Job Portal Jobs:', portalJobs);

  const d7 = new Date();
  d7.setDate(d7.getDate() - 7);

  const careers7d = await prisma.job.count({
    where: {
      source: 'careers',
      isActive: true,
      postedAtDate: { gte: d7 }
    }
  });

  const oldestCareerJob = await prisma.job.findFirst({
    where: { source: 'careers', isActive: true },
    orderBy: { postedAtDate: 'desc' }
  });

  console.log('Careers posted in last 7 days:', careers7d);
  console.log('Newest career job postedAtDate:', oldestCareerJob?.postedAtDate);

  const sources = await prisma.job.groupBy({
    by: ['source'],
    _count: { id: true },
    orderBy: { _count: { id: 'desc' } }
  });

  console.log('\n=== JOBS BY SOURCE ===');
  for (const s of sources) {
    const srcName = s.source ? s.source : 'unknown/null';
    console.log(`- ${srcName}: ${s._count.id}`);
  }

  const categories = await prisma.job.groupBy({
    by: ['sourceCategory'],
    _count: { id: true }
  });

  console.log('\n=== JOBS BY SOURCE CATEGORY ===');
  for (const c of categories) {
    const catName = c.sourceCategory ? c.sourceCategory : 'NULL';
    console.log(`- ${catName}: ${c._count.id}`);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
