import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function apiNotFoundResponse() {
  return NextResponse.json(
    { success: false, error: 'API endpoint not found' },
    { status: 404 }
  );
}

export async function GET() {
  return apiNotFoundResponse();
}

export async function POST() {
  return apiNotFoundResponse();
}

export async function PUT() {
  return apiNotFoundResponse();
}

export async function PATCH() {
  return apiNotFoundResponse();
}

export async function DELETE() {
  return apiNotFoundResponse();
}
