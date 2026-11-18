import { requireSourcesAuth } from '../lib/auth.ts';
import { optionalEnv, requireEnv } from '../lib/env.ts';
import { AppError, badRequest, configError, unauthorized } from '../lib/errors.ts';
import { createHandler, json } from '../lib/http.ts';
import { createFacebookOAuthState } from '../lib/facebook-oauth.ts';

function trustedAppOrigin(req: Request): string {
  const configured = optionalEnv('PUBLIC_APP_URL');
  const origin = configured ? new URL(configured).origin : new URL(req.url).origin;
  const parsed = new URL(origin);
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw configError('PUBLIC_APP_URL (must be HTTPS)');
  }
  return parsed.origin;
}

export default createHandler({
  name: 'auth.facebook.start',
  methods: ['POST'],
  auth: 'none',
  async handle({ req }) {
    const identity = await requireSourcesAuth(req);
    if (identity.source !== 'supabase_token' || !identity.userId) throw unauthorized('A signed-in ClarithmIA user is required.');
    if (identity.role !== 'admin' && identity.role !== 'editor') {
      throw new AppError(403, 'INSUFFICIENT_ROLE', 'Only organization admins and editors can connect Facebook.', { retryable: false });
    }

    const appId = requireEnv('META_APP_ID');
    const redirectUri = requireEnv('FACEBOOK_OAUTH_REDIRECT_URI');
    const appOrigin = trustedAppOrigin(req);
    const callback = new URL(redirectUri);
    if (callback.protocol !== 'https:' && callback.hostname !== 'localhost' && callback.hostname !== '127.0.0.1') {
      throw configError('FACEBOOK_OAUTH_REDIRECT_URI (must be HTTPS)');
    }
    if (!callback.pathname.endsWith('/api/auth/facebook/callback')) {
      throw badRequest('INVALID_FACEBOOK_REDIRECT_URI', 'Facebook redirect URI must point to /api/auth/facebook/callback.');
    }

    const state = await createFacebookOAuthState({
      userId: identity.userId,
      organizationId: identity.orgId,
      appOrigin,
      redirectUri,
    });
    const authorize = new URL('https://www.facebook.com/v26.0/dialog/oauth');
    authorize.searchParams.set('client_id', appId);
    authorize.searchParams.set('redirect_uri', redirectUri);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('state', state);
    authorize.searchParams.set('scope', 'pages_show_list,pages_read_engagement,pages_read_user_content');
    authorize.searchParams.set('auth_type', 'rerequest');

    return { body: { authorizationUrl: authorize.toString() } };
  },
});
