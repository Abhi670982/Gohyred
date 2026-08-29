import { prisma } from "../src/lib/prisma";
async function main() {
  const profiles = await prisma.profile.groupBy({ by: ["department"], _count: { id: true }, orderBy: { _count: { id: "desc" } } });
  for (const p of profiles) console.log((p.department ?? "NULL") + ": " + p._count.id);
  
  const users = await prisma.profile.findMany({ where: { department: { not: null } }, select: { userId: true, department: true }, take: 5 });
  console.log("\nSample users with dept:");
  for (const u of users) console.log("  " + u.userId + " -> " + u.department);
}
main().catch(console.error);
