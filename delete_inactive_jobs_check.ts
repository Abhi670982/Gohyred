import dotenv from "dotenv";
dotenv.config({ path: ".env" });
import { prisma } from "./src/lib/prisma";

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
    process.exit(0);
  });
