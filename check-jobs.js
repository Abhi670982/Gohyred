const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const count = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });
  console.log('Total jobs:', count, 'Active jobs:', activeJobs);
  const sample = await prisma.job.findFirst();
  console.log('Sample job:', sample);
}

main().finally(() => prisma.$disconnect());
