import { constantTimeEqual } from './auth.ts';
import { unauthorized } from './errors.ts';
import { getIntegrationById, getIntegrationSecret, isIntegrationId } from './integrations.ts';

/** Resolve tenant from the integration UUID stored server-side, never from the payload. */
export async function resolveWebhookIntegration(req: Request, url: URL) {
  const integrationId = url.searchParams.get('integration_id');
  const candidate = req.headers.get('x-webhook-token')?.trim();
  if (!integrationId || !isIntegrationId(integrationId) || !candidate) {
    throw unauthorized('Invalid webhook credentials.');
  }

  const integration = await getIntegrationById(integrationId);
  if (!integration || integration.provider !== 'webhook' || !['pending', 'connected'].includes(integration.status)) {
    throw unauthorized('Invalid webhook credentials.');
  }

  const secret = await getIntegrationSecret(integration.organization_id, integration.id, 'webhook_secret');
  if (!secret || !(await constantTimeEqual(candidate, secret))) {
    throw unauthorized('Invalid webhook credentials.');
  }
  return integration;
}
