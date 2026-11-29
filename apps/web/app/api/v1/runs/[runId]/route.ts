import type { NextResponse } from 'next/server';
import { handleGetCalculationRun } from '../../../../../lib/calculations/handlers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<NextResponse> {
  const { runId } = await context.params;
  return handleGetCalculationRun(request, { runId });
}
