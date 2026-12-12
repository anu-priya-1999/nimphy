import type { NextResponse } from 'next/server';
import { handleGetDossierPreview } from '@/lib/dossiers/handlers';

export const dynamic = 'force-dynamic';

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<NextResponse> {
  const { runId } = await context.params;
  return handleGetDossierPreview(request, { runId });
}
