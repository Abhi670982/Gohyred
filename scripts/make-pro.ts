import { PlanId, SubscriptionStatus, BillingInterval } from '@prisma/client';
import { prisma } from '../src/lib/prisma';

async function main() {
  const emails = [
    'thomasramesh449@gmail.com'
  ];

  // 1. Ensure plans exist
  const planIds = [PlanId.free, PlanId.pro_monthly, PlanId.pro_yearly, PlanId.recruiter];
  
  for (const pid of planIds) {
    let name = "Free";
    let price = 0;
    let interval = null;
    let features: string[] = [];
    
    if (pid === PlanId.pro_monthly) {
      name = "Pro Monthly";
      price = 29900;
      interval = BillingInterval.monthly;
      features = ["AI Resume Builder", "Smart Matching", "Interview Prep"];
    } else if (pid === PlanId.pro_yearly) {
      name = "Pro Yearly";
      price = 299900;
      interval = BillingInterval.yearly;
      features = ["AI Resume Builder", "Smart Matching", "Interview Prep"];
    } else if (pid === PlanId.recruiter) {
      name = "Recruiter Plan";
      price = 0;
      features = ["Enterprise Features", "Dedicated Manager"];
    }

    await prisma.plan.upsert({
      where: { planId: pid },
      update: { name, price, interval, features },
      create: { planId: pid, name, price, interval, features },
    });
  }

  const proPlan = await prisma.plan.findUnique({
    where: { planId: PlanId.pro_monthly }
  });

  if (!proPlan) {
    console.error("Pro plan not found");
    return;
  }

  for (const email of emails) {
    // case-insensitive search
    const user = await prisma.user.findFirst({
      where: { 
        email: {
          equals: email,
          mode: 'insensitive'
        } 
      }
    });

    if (!user) {
      console.log(`User not found: ${email}`);
      continue;
    }

    console.log(`Making user PRO: ${email} (ID: ${user.id})`);

    await prisma.subscription.upsert({
      where: { userId: user.id },
      update: {
        planId: proPlan.id,
        status: SubscriptionStatus.active,
        interval: BillingInterval.monthly,
        currentPeriodStart: new Date(),
        // give 1 year validity maybe? or just leave it active indefinitely
        currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), 
        clerkUserId: user.clerkId,
        email: user.email,
        paymentProvider: "manual",
      },
      create: {
        userId: user.id,
        planId: proPlan.id,
        status: SubscriptionStatus.active,
        interval: BillingInterval.monthly,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), 
        clerkUserId: user.clerkId,
        email: user.email,
        paymentProvider: "manual",
      }
    });

    console.log(`Successfully made ${email} PRO.`);
  }
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
