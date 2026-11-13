import { requireSourcesAuth } from '../server/lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../server/lib/errors.ts';
import { optionalEnv } from '../server/lib/env.ts';
import { createHandler } from '../server/lib/http.ts';
import { fetchJson } from '../server/lib/http-client.ts';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-](\d{2}):(\d{2}))$/;
const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;
const FILTERS = ['source', 'channel', 'sentiment', 'category'] as const;
type FilterName = typeof FILTERS[number];

function parseDateParam(value: string | null, name: string): string {
  const match = value ? ISO_DATE.exec(value) : null;
  const year = Number(match?.[1]);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  const hour = Number(match?.[4]);
  const minute = Number(match?.[5]);
  const second = Number(match?.[6] ?? 0);
  const offsetHour = Number(match?.[7] ?? 0);
  const offsetMinute = Number(match?.[8] ?? 0);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const validCalendarDate = !!match && month >= 1 && month <= 12 && day >= 1 && day <= (daysInMonth[month - 1] ?? 0)
    && hour <= 23 && minute <= 59 && second <= 59 && offsetHour <= 23 && offsetMinute <= 59;
  if (!validCalendarDate || !Number.isFinite(Date.parse(value!))) {
    throw badRequest('INVALID_DATE_RANGE', `Query parameter "${name}" must be an ISO-8601 timestamp with timezone.`);
  }
  return new Date(value).toISOString();
}

function parseFilter(url: URL, name: FilterName): string | null {
  const raw = url.searchParams.get(name);
  const value = raw?.trim() ?? '';
  if (!value) return null;
  if (value.length > 100 || [...value].some((character) => character.charCodeAt(0) < 32)) {
    throw badRequest('INVALID_REPORT_FILTER', `The "${name}" filter is invalid.`);
  }
  if (name === 'sentiment' && !['positive', 'neutral', 'negative'].includes(value)) {
    throw badRequest('INVALID_REPORT_FILTER', 'The sentiment filter is invalid.');
  }
  return value;
}

export default createHandler({
  name: 'reports.analytics',
  methods: ['GET'],
  auth: 'none',
  cors: true,
  async handle({ req, url, deadlineAt, log }) {
    const identity = await requireSourcesAuth(req);
    if (identity.source !== 'supabase_token') {
      throw unauthorized('A Supabase user session is required for Reports.');
    }

    const authorization = req.headers.get('authorization')?.trim() ?? '';
    const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
    const accessToken = tokenMatch?.[1]?.trim();
    if (!accessToken || accessToken.length > 8192) {
      throw unauthorized('A valid Supabase access token is required.');
    }

    const from = parseDateParam(url.searchParams.get('from'), 'from');
    const to = parseDateParam(url.searchParams.get('to'), 'to');
    const fromMs = Date.parse(from);
    const toMs = Date.parse(to);
    if (fromMs >= toMs) throw badRequest('INVALID_DATE_RANGE', 'The "from" timestamp must be earlier than "to".');
    if (toMs - fromMs > MAX_RANGE_MS) {
      throw badRequest('DATE_RANGE_TOO_LARGE', 'Reports date ranges cannot exceed 366 days.');
    }

    const filters = Object.fromEntries(FILTERS.map((name) => [name, parseFilter(url, name)])) as Record<FilterName, string | null>;
    const supabaseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const anonKey = optionalEnv('SUPABASE_ANON_KEY') ?? optionalEnv('VITE_SUPABASE_ANON_KEY');
    if (!supabaseUrl) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_URL.', { retryable: false });
    if (!anonKey) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_ANON_KEY.', { retryable: false });

    const result = await fetchJson<Record<string, unknown>>({
      upstream: 'Supabase Reports Analytics',
      url: supabaseUrl + '/rest/v1/rpc/reports_analytics',
      method: 'POST',
      headers: {
        apikey: anonKey,
        authorization: 'Bearer ' + accessToken,
        'content-type': 'application/json',
      },
      body: {
        p_organization_id: identity.orgId,
        p_from: from,
        p_to: to,
        p_source: filters.source,
        p_channel: filters.channel,
        p_sentiment: filters.sentiment,
        p_category: filters.category,
      },
      deadlineAt,
      log,
    });

    if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
      throw new AppError(502, 'REPORTS_INVALID_RESPONSE', 'Reports analytics returned an invalid response.', { retryable: true });
    }
    return { body: { reports: result.data } };
  },
});
