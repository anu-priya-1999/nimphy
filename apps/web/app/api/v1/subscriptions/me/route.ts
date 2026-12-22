import { handleGetMySubscription } from '@/lib/subscriptions/handlers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleGetMySubscription(request);
}
