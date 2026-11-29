import type { NextResponse } from 'next/server';
import { handleGetRulePack } from '../../../../../lib/calculations/handlers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ packId: string }> },
): Promise<NextResponse> {
  const { packId } = await context.params;
  return handleGetRulePack(request, { packId });
}
