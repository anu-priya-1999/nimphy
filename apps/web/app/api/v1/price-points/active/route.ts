import type { NextResponse } from 'next/server';
import { handleGetActivePricePoints } from '@/lib/payments/handlers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<NextResponse> {
  return handleGetActivePricePoints(request);
}
