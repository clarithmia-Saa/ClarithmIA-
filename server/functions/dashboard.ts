import { requireSourcesAuth } from '../lib/auth.ts';
import { badRequest, AppError, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_RANGE_MS = 366 * 24 * 60 * 60 * 1000;

function parseDateParam(value: string | null, name: string): string {
  if (!value || !ISO_DATE.test(value) || !Number.isFinite(Date.parse(value))) {
    throw badRequest('INVALID_DATE_RANGE', `Query parameter "${name}" must be an ISO-8601 timestamp with timezone.`);
  }
  return new Date(value).toISOString();
}

export default createHandler({
  name: 'dashboard.analytics',
  methods: ['GET'],
  auth: 'none',
  cors: true,
  async handle({ req, url, deadlineAt, log }) {
    const identity = await requireSourcesAuth(req);
    if (identity.source !== 'supabase_token') {
      throw unauthorized('A Supabase user session is required for Dashboard analytics.');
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
      throw badRequest('DATE_RANGE_TOO_LARGE', 'Dashboard date ranges cannot exceed 366 days.');
    }

    const sourceValue = url.searchParams.get('source');
    const source = sourceValue?.trim() || null;
    if (source && (source.length > 100 || [...source].some((character) => character.charCodeAt(0) < 32))) {
      throw badRequest('INVALID_SOURCE_FILTER', 'The source filter is invalid.');
    }

    const supabaseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const anonKey = optionalEnv('SUPABASE_ANON_KEY') ?? optionalEnv('VITE_SUPABASE_ANON_KEY');
    if (!supabaseUrl) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_URL.', { retryable: false });
    if (!anonKey) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_ANON_KEY.', { retryable: false });

    const result = await fetchJson<Record<string, unknown>>({
      upstream: 'Supabase Dashboard Analytics',
      url: supabaseUrl + '/rest/v1/rpc/dashboard_analytics',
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
        p_source: source,
      },
      deadlineAt,
      log,
    });

    if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
      throw new AppError(502, 'DASHBOARD_INVALID_RESPONSE', 'Dashboard analytics returned an invalid response.', { retryable: true });
    }

    return { body: { analytics: result.data } };
  },
});
