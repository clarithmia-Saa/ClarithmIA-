import { createHandler } from '../lib/http.ts';
import { badRequest } from '../lib/errors.ts';
import { requireSourcesAuth } from '../lib/auth.ts';

const CATALOG = [
  { provider: 'zendesk', platform: 'support', name: 'Zendesk', category: 'customer_service', terms: 'zendesk suporte atendimento helpdesk tickets' },
  { provider: 'webhook', platform: 'webhook', name: 'Webhook', category: 'customer_service', terms: 'webhook api endpoint atendimento' },
  { provider: 'instagram', platform: 'instagram', name: 'Instagram', category: 'social_networks', terms: 'instagram meta social' },
  { provider: 'tiktok', platform: 'tiktok', name: 'TikTok', category: 'social_networks', terms: 'tiktok vídeos social' },
  { provider: 'x', platform: 'x', name: 'X', category: 'social_networks', terms: 'twitter x social' },
  { provider: 'youtube', platform: 'youtube', name: 'YouTube', category: 'social_networks', terms: 'youtube vídeos canal' },
  { provider: 'facebook', platform: 'facebook', name: 'Facebook', category: 'social_networks', terms: 'facebook meta social' },
  { provider: 'linkedin', platform: 'linkedin', name: 'LinkedIn', category: 'social_networks', terms: 'linkedin social empresa' },
  { provider: 'appstore', platform: 'appstore', name: 'App Store', category: 'reviews', terms: 'app store apple avaliações reviews' },
  { provider: 'playstore', platform: 'playstore', name: 'Google Play', category: 'reviews', terms: 'google play android avaliações reviews' },
] as const;

/** Search is intentionally restricted to the integration catalogue; it never queries feedback records. */
export default createHandler({
  name: 'search.integrations',
  methods: ['GET'],
  auth: 'sources',
  async handle({ req }) {
    const auth = await requireSourcesAuth(req);
    if (!auth) throw new Error('Authenticated workspace context is required.');
    const url = new URL(req.url);
    const query = (url.searchParams.get('q') ?? '').trim().toLocaleLowerCase().slice(0, 120);
    const allowed = new Set(['all', 'customer_service', 'social_networks', 'reviews']);
    const category = url.searchParams.get('category') ?? 'all';
    if (!allowed.has(category)) throw badRequest('INVALID_SEARCH_CATEGORY', 'Unsupported integration category.');
    const integrations = CATALOG.filter((item) =>
      (category === 'all' || item.category === category) &&
      (!query || `${item.name} ${item.terms}`.toLocaleLowerCase().includes(query)),
    ).map(({ terms: _terms, ...item }) => item);
    return { body: { integrations, category, query, scope: 'integration_catalog', feedbackSearch: false } };
  },
});
