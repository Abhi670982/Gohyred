import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Simple in-memory cache (60s TTL) to avoid repeated DB queries
let cached: any = null;
let cacheTime = 0;
const TTL_MS = 60_000;

export async function GET() {
  const now = Date.now();
  if (cached && now - cacheTime < TTL_MS) {
    return NextResponse.json(cached);
  }

  try {
    const [
      activeJobs,
      companiesResult,
      departmentsResult,
      sourcesResult,
      remoteJobs,
      activeStartups,
    ] = await Promise.all([
      prisma.job.count({ where: { isActive: true } }),
      prisma.job.findMany({
        where: { isActive: true },
        select: { normalizedCompany: true },
        distinct: ['normalizedCompany'],
      }),
      prisma.job.groupBy({
        by: ['department'],
        where: { isActive: true, department: { not: null } },
        _count: true,
      }),
      prisma.job.groupBy({
        by: ['source'],
        where: { isActive: true, source: { not: null } },
        _count: true,
      }),
      prisma.job.count({ where: { isActive: true, isRemote: true } }),
      prisma.startup.count({ where: { activeJobCount: { gt: 0 } } }),
    ]);

    const uniqueCompanies = companiesResult.filter(j => j.normalizedCompany).length;
    const departmentNames = departmentsResult.map(d => d.department).filter(Boolean) as string[];
    const sourceNames = sourcesResult.map(s => s.source).filter(Boolean) as string[];

    const data = {
      jobs: activeJobs,
      companies: uniqueCompanies,
      departments: departmentNames,
      departmentCount: departmentNames.length,
      sources: sourceNames,
      sourceCount: sourceNames.length,
      remoteJobs,
      startups: activeStartups,
    };

    cached = { success: true, data };
    cacheTime = now;

    return NextResponse.json(cached);
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
