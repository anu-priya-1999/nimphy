import type { NextResponse } from 'next/server';
import {
  handleGenerateMemo,
  handleGetLatestMemoForRun,
} from '../../../../../../lib/memos/handlers';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<NextResponse> {
  const { runId } = await context.params;
  return handleGenerateMemo(request, { runId });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<NextResponse> {
  const { runId } = await context.params;
  return handleGetLatestMemoForRun(request, { runId });
}
