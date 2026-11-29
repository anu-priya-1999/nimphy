import type { NextResponse } from 'next/server';
import { handleRunCalculation } from '../../../../../../../../lib/calculations/handlers';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ caseId: string; n: string }> },
): Promise<NextResponse> {
  const { caseId, n } = await context.params;
  return handleRunCalculation(request, { caseId, revisionNo: n });
}
