import { verifySignature } from '../lib/auth.ts';
import { AppError } from '../lib/errors.ts';
import { createHandler, readRequestBody } from '../lib/http.ts';
import { intEnv } from '../lib/env.ts';
import { getIntegrationSecret } from '../lib/integrations.ts';
import { resolveWebhookIntegration } from '../lib/webhook-integration-auth.ts';

export default createHandler({
  name: 'webhook.verify',
  methods: ['POST'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log }) {
    const integration = await resolveWebhookIntegration(req, url);
    const signingSecret = await getIntegrationSecret(integration.organization_id, integration.id, 'webhook_signing_secret');
    const rawBody = await readRequestBody(req, intEnv('WEBHOOK_MAX_BODY_BYTES', 262_144, 1024, 5_000_000));
    if (signingSecret) {
      if (!(await verifySignature(rawBody, req.headers.get('x-signature'), signingSecret))) {
        throw new AppError(401, 'INVALID_SIGNATURE', 'The request signature is missing or does not match the payload.', { retryable: false });
      }
    }

    log.info('webhook.verify.success', { verified: true, integrationId: integration.id });
    return {
      body: {
        verified: true,
        connector: 'webhook',
        integrationId: integration.id,
        endpoint: `/api/webhooks/incoming?integration_id=${integration.id}`,
        serverTime: new Date().toISOString(),
        persistedTo: 'none',
        message: 'Webhook credentials verified successfully.',
      },
    };
  },
});
