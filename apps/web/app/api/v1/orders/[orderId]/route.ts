import type { NextResponse } from 'next/server';
import { handleGetOrderStatus } from '@/lib/payments/handlers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ orderId: string }> },
): Promise<NextResponse> {
  const { orderId } = await context.params;
  return handleGetOrderStatus(request, { orderId });
}
