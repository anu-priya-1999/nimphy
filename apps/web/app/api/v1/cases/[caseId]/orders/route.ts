import type { NextResponse } from 'next/server';
import { handleCreateOrder } from '@/lib/payments/handlers';

export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ caseId: string }> },
): Promise<NextResponse> {
  const { caseId } = await context.params;
  return handleCreateOrder(request, { caseId });
}
