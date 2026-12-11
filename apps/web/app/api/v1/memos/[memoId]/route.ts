import type { NextResponse } from 'next/server';
import { handleGetMemo } from '../../../../../lib/memos/handlers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ memoId: string }> },
): Promise<NextResponse> {
  const { memoId } = await context.params;
  return handleGetMemo(request, { memoId });
}
