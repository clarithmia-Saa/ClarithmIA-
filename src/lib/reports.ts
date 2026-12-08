import { getAuthToken, supabase } from '@/lib/supabase';

export interface ReportsData {
  period: { from: string; to: string; timezone: string };
  filters: { source: string | null; channel: string | null; sentiment: string | null; category: string | null };
  kpis: { total_feedback: number; high_urgency_count: number; critical_count: number };
  sentiment_distribution: Record<string, { count: number; percent: number | null }>;
  channel_distribution: Array<{ channel: string; count: number; percent: number | null }>;
  urgency_distribution: Array<{ level: string; count: number; percent: number | null }>;
  trend: Array<{ date: string; total: number; positive: number; neutral: number; negative: number }>;
  availability: { nps: string; problem_resolution: string };
}

export async function fetchReports(from: Date, to: Date, signal: AbortSignal, organizationId: string | null): Promise<ReportsData> {
  const token = await getAuthToken();
  if (!token) throw new Error('AUTH_REQUIRED');

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('AUTH_REQUIRED');

  if (!organizationId) throw new Error('ORGANIZATION_REQUIRED');

  const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  const response = await fetch('/api/reports?' + params.toString(), {
    method: 'GET',
    headers: {
      authorization: 'Bearer ' + token,
      'x-organization-id': organizationId,
    },
    signal,
  });

  let body: { reports?: ReportsData; error?: { message?: string }; message?: string };
  try {
    body = await response.json() as typeof body;
  } catch {
    throw new Error('INVALID_RESPONSE');
  }

  if (!response.ok) throw new Error(body.error?.message || body.message || 'REPORTS_REQUEST_FAILED');
  if (!body.reports || typeof body.reports !== 'object' || !body.reports.kpis || !Array.isArray(body.reports.trend)) {
    throw new Error('INVALID_RESPONSE');
  }
  return body.reports;
}
