require("dotenv").config({ path: ".env.local" });
const { prisma } = require("./src/lib/prisma.ts");

async function main() {
  const activeCount = await prisma.job.count({
    where: { isActive: true }
  });
  const inactiveCount = await prisma.job.count({
    where: { isActive: false }
  });

  console.log(`Active Jobs: ${activeCount}`);
  console.log(`Inactive Jobs: ${inactiveCount}`);
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    // Note: Due to proxy wrapper, we just exit, or we can try disconnecting if available
    process.exit(0);
  });
