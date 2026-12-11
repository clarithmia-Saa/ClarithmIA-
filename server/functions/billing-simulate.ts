import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError, badRequest, unauthorized } from '../lib/errors.ts';
import { optionalEnv } from '../lib/env.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';

type SimulationAction = 'change_plan' | 'cancel' | 'resume';
const PLAN_CODES = new Set(['free', 'pro', 'business']);
const CYCLES = new Set(['monthly', 'annual']);

export default createHandler({
  name: 'billing.simulate',
  methods: ['POST'],
  auth: 'none',
  async handle({ req, deadlineAt, log }) {
    if (optionalEnv('VERCEL_ENV') !== 'preview' || optionalEnv('BILLING_SIMULATION_ENABLED') !== 'true') {
      throw new AppError(404, 'BILLING_SIMULATION_DISABLED', 'Billing simulation is not enabled in this environment.', { retryable: false });
    }

    const identity = await requireSourcesAuth(req);
    if (identity.source !== 'supabase_token' || !identity.userId) {
      throw unauthorized('A signed-in organization administrator is required.');
    }
    if (identity.role !== 'admin') {
      throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization administrators can simulate billing changes.', { retryable: false });
    }

    let body: unknown;
    try { body = await req.json(); } catch { throw badRequest('INVALID_JSON', 'Request body must be valid JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw badRequest('INVALID_BODY', 'Request body must be a JSON object.');
    }
    const input = body as Record<string, unknown>;
    if (!['change_plan', 'cancel', 'resume'].includes(String(input.action))) {
      throw badRequest('INVALID_BILLING_ACTION', 'Unsupported billing simulation action.');
    }
    const action = input.action as SimulationAction;
    const plan = input.plan;
    const cycle = input.cycle;
    if (action === 'change_plan' && (typeof plan !== 'string' || !PLAN_CODES.has(plan) || typeof cycle !== 'string' || !CYCLES.has(cycle))) {
      throw badRequest('INVALID_BILLING_PLAN', 'A valid plan and billing cycle are required.');
    }

    const supabaseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_URL.', { retryable: false });
    if (!serviceKey) throw new AppError(500, 'CONFIG_MISSING', 'Server configuration is incomplete: SUPABASE_SERVICE_ROLE_KEY.', { retryable: false });

    const result = await fetchJson<Record<string, unknown>>({
      upstream: 'Supabase Billing Simulation',
      url: supabaseUrl + '/rest/v1/rpc/simulate_billing_action',
      method: 'POST',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'content-type': 'application/json' },
      body: {
        p_organization_id: identity.orgId,
        p_action: action,
        p_plan_code: action === 'change_plan' ? plan : null,
        p_cycle: action === 'change_plan' ? cycle : null,
        p_actor_user_id: identity.userId,
        p_idempotency_key: crypto.randomUUID(),
      },
      deadlineAt,
      log,
    });
    if (!result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
      throw new AppError(502, 'BILLING_SIMULATION_INVALID_RESPONSE', 'Billing simulation returned an invalid response.', { retryable: true });
    }
    log.info('billing.simulation.completed', { organizationId: identity.orgId, action, actorUserId: identity.userId });
    return { body: { simulation: result.data, simulated: true } };
  },
});
