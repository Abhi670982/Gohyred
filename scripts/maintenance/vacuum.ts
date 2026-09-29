import { prisma } from "../../src/lib/prisma";

async function main() {
  console.log("Running VACUUM FULL jobs...");
  await prisma.$executeRawUnsafe('VACUUM FULL jobs;');
  console.log("VACUUM FULL complete.");
}

main().catch(console.error).finally(() => prisma.$disconnect());
