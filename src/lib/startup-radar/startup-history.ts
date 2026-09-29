/**
 * Startup Radar — Dedicated Startup History & Lifecycle Audit Service
 *
 * Tracks granular lifecycle state transitions, discovery, location updates,
 * live promotions, and removals for Startup Radar companies.
 *
 * HARD REQUIREMENT:
 * Startup History is strictly isolated from general user/job activity logs.
 */

import { prisma } from "@/lib/prisma";
import type { StartupHistoryEventType } from "@prisma/client";

export interface RecordStartupHistoryParams {
  startupId: string;
  startupName: string;
  eventType: StartupHistoryEventType;
  previousState?: string | null;
  newState?: string | null;
  details?: string | null;
  metadata?: Record<string, unknown> | null;
  adminId?: string | null;
  adminEmail?: string | null;
}

/**
 * Records a new immutable Startup History event entry.
 */
export async function recordStartupHistory(params: RecordStartupHistoryParams) {
  try {
    return await prisma.startupHistory.create({
      data: {
        startupId: params.startupId,
        startupName: params.startupName,
        eventType: params.eventType,
        previousState: params.previousState || null,
        newState: params.newState || null,
        details: params.details || null,
        metadata: (params.metadata as any) || undefined,
        adminId: params.adminId || null,
        adminEmail: params.adminEmail || null,
      },
    });
  } catch (error) {
    // Audit logging should never crash the main transaction/operation
    console.error("[StartupHistory] Failed to record history event:", error);
    return null;
  }
}

export interface ListStartupHistoryOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  eventType?: StartupHistoryEventType | "ALL";
  startupId?: string;
}

export interface StartupHistoryListItem {
  id: string;
  startupId: string;
  startupName: string;
  eventType: StartupHistoryEventType;
  previousState: string | null;
  newState: string | null;
  details: string | null;
  metadata: unknown;
  adminEmail: string | null;
  createdAt: string;
}

export interface ListStartupHistoryResult {
  items: StartupHistoryListItem[];
  total: number;
  page: number;
  pages: number;
}

/**
 * Lists Startup History logs with pagination, search, and event filtering.
 */
export async function listStartupHistory(
  options: ListStartupHistoryOptions = {}
): Promise<ListStartupHistoryResult> {
  const page = Math.max(1, options.page || 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize || 20));
  const skip = (page - 1) * pageSize;

  const where: any = {};

  if (options.eventType && options.eventType !== "ALL") {
    where.eventType = options.eventType;
  }

  if (options.startupId) {
    where.startupId = options.startupId;
  }

  if (options.search && options.search.trim().length > 0) {
    const q = options.search.trim();
    where.OR = [
      { startupName: { contains: q, mode: "insensitive" } },
      { details: { contains: q, mode: "insensitive" } },
      { adminEmail: { contains: q, mode: "insensitive" } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.startupHistory.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: pageSize,
    }),
    prisma.startupHistory.count({ where }),
  ]);

  const items: StartupHistoryListItem[] = rows.map((r) => ({
    id: r.id,
    startupId: r.startupId,
    startupName: r.startupName,
    eventType: r.eventType,
    previousState: r.previousState,
    newState: r.newState,
    details: r.details,
    metadata: r.metadata,
    adminEmail: r.adminEmail,
    createdAt: r.createdAt.toISOString(),
  }));

  return {
    items,
    total,
    page,
    pages: Math.ceil(total / pageSize) || 1,
  };
}
