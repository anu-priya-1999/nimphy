import { handleGetPlans } from '@/lib/subscriptions/handlers';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handleGetPlans(request);
}
