import { requireSourcesAuth } from '../lib/auth.ts';
import { AppError } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { rotateOrganizationIntegrationSecrets } from '../lib/integrations.ts';
export const config = { path: '/api/integrations/rotate-secrets' };
export default createHandler({
  name: 'integrations.rotate-secrets', methods: ['POST'], auth: 'none',
  async handle({ req, log }) {
    const identity = await requireSourcesAuth(req);
    if (identity.role !== 'admin') throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only an organization admin can rotate integration secrets.', { retryable: false });
    const result = await rotateOrganizationIntegrationSecrets(identity.orgId);
    log.info('integrations.secrets_rotated', { organizationId: identity.orgId, ...result });
    return { body: { organizationId: identity.orgId, ...result } };
  },
});
