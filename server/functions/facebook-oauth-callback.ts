import { createHandler } from '../lib/http.ts';
import { AppError } from '../lib/errors.ts';
import { optionalEnv, requireEnv } from '../lib/env.ts';
import { completeFacebookOAuth, getFacebookOAuthOrigin } from '../lib/facebook-oauth.ts';

function popupResponse(status: 'connected' | 'error', details: { pageCount?: number; code?: string } = {}, targetOrigin = ''): Response {
  const safeOrigin = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(targetOrigin) ? targetOrigin : '';
  const payload = JSON.stringify({
    type: 'clarithmia:facebook-oauth',
    status,
    ...(typeof details.pageCount === 'number' ? { pageCount: details.pageCount } : {}),
    ...(details.code ? { code: details.code } : {}),
  });
  const script = safeOrigin
    ? `if (window.opener) { window.opener.postMessage(${payload}, ${JSON.stringify(safeOrigin)}); window.close(); }`
    : '';
  const title = status === 'connected' ? 'Facebook autorizado' : 'Não foi possível conectar o Facebook';
  const message = status === 'connected'
    ? 'A autorização foi concluída. Você já pode retornar ao ClarithmIA.'
    : 'A autorização não foi concluída. Retorne ao ClarithmIA e tente novamente.';
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:16px system-ui;background:#f8fafc;color:#0f172a;display:grid;place-items:center;min-height:100vh;margin:0"><main style="max-width:420px;padding:32px;text-align:center;background:white;border-radius:16px;box-shadow:0 8px 30px #0f172a12"><h1>${title}</h1><p>${message}</p><button onclick="window.close()" style="padding:12px 18px;border:0;border-radius:8px;background:#2563eb;color:white;cursor:pointer">Fechar janela</button></main><script>${script}</script></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" } });
}

export default createHandler({
  name: 'auth.facebook.callback',
  methods: ['GET'],
  auth: 'none',
  async handle({ url, log }) {
    const state = url.searchParams.get('state') ?? '';
    const code = url.searchParams.get('code');
    const providerError = url.searchParams.get('error');
    if (!state || state.length > 256) return popupResponse('error', { code: 'INVALID_STATE' }, optionalEnv('PUBLIC_APP_URL') ?? '');

    const appOrigin = await getFacebookOAuthOrigin(state).catch(() => null);
    let context;
    try {
      context = await completeFacebookOAuth({
        state,
        code,
        providerError,
        appId: optionalEnv('META_APP_ID') ?? requireEnv('META_INSTAGRAM_APP_ID'),
        appSecret: optionalEnv('META_APP_SECRET') ?? requireEnv('META_INSTAGRAM_APP_SECRET'),
        redirectUri: requireEnv('FACEBOOK_OAUTH_REDIRECT_URI'),
      });
    } catch (error) {
      const appError = error instanceof AppError ? error : null;
      log.warn('auth.facebook.callback_failed', { code: appError?.code ?? 'OAUTH_FAILED' });
      return popupResponse('error', { code: appError?.code ?? 'OAUTH_FAILED' }, appOrigin ?? optionalEnv('PUBLIC_APP_URL') ?? '');
    }

    log.info('auth.facebook.connected', { organizationId: context.organizationId, integrationId: context.integrationId, pageCount: context.pageCount });
    return popupResponse('connected', { pageCount: context.pageCount }, context.appOrigin);
  },
});
