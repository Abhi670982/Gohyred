import 'dotenv/config';
import { prisma } from '../src/lib/prisma';

async function main() {
  try {
    const count = await prisma.job.count();
    const activeJobs = await prisma.job.count({ where: { isActive: true } });
    console.log('Total jobs:', count, 'Active jobs:', activeJobs);
    
    const sample = await prisma.job.findFirst({ where: { source: { contains: 'sarkari' } } });
    console.log('Sample sarkari job:', sample ? { id: sample.id, source: sample.source, sourceCategory: sample.sourceCategory, category: sample.category } : 'No jobs found');
    
    const categories = await prisma.job.groupBy({ by: ['sourceCategory', 'source'], _count: { id: true }, orderBy: { _count: { id: 'desc' } }, take: 10 });
    console.log('Categories:', categories);
  } catch (err) {
    console.error('Error:', err);
  } finally {
    process.exit(0);
  }
}
main();
