import { unauthorized } from './errors.ts';

const GITHUB_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
const GITHUB_OIDC_AUDIENCE = 'clarithmia-knowledge-scheduler';
const GITHUB_REPOSITORY = 'clarithmia-Saa/ClarithmIA-';
const GITHUB_OWNER = 'clarithmia-Saa';
const GITHUB_WORKFLOW_REF = 'clarithmia-Saa/ClarithmIA-/.github/workflows/knowledge-scheduler.yml@refs/heads/main';
const GITHUB_REF = 'refs/heads/main';
const MAX_OIDC_TOKEN_LENGTH = 16_384;

type OidcClaims = {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  iat?: unknown;
  repository?: unknown;
  repository_owner?: unknown;
  ref?: unknown;
  workflow_ref?: unknown;
  event_name?: unknown;
};

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw unauthorized('Invalid scheduler identity.');
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function decodeJsonSegment<T>(value: string): T {
  try {
    return JSON.parse(new TextDecoder().decode(decodeBase64Url(value))) as T;
  } catch {
    throw unauthorized('Invalid scheduler identity.');
  }
}

async function verifyGitHubActionsToken(token: string): Promise<void> {
  if (token.length > MAX_OIDC_TOKEN_LENGTH) throw unauthorized('Invalid scheduler identity.');
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !part)) throw unauthorized('Invalid scheduler identity.');

  const header = decodeJsonSegment<{ alg?: unknown; kid?: unknown }>(parts[0]!);
  const claims = decodeJsonSegment<OidcClaims>(parts[1]!);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length > 200) {
    throw unauthorized('Invalid scheduler identity.');
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    claims.iss !== GITHUB_OIDC_ISSUER ||
    claims.aud !== GITHUB_OIDC_AUDIENCE ||
    claims.repository !== GITHUB_REPOSITORY ||
    claims.repository_owner !== GITHUB_OWNER ||
    claims.ref !== GITHUB_REF ||
    claims.workflow_ref !== GITHUB_WORKFLOW_REF ||
    !['schedule', 'workflow_dispatch', 'repository_dispatch'].includes(String(claims.event_name)) ||
    typeof claims.exp !== 'number' ||
    claims.exp <= now ||
    claims.exp > now + 15 * 60 ||
    (typeof claims.nbf === 'number' && claims.nbf > now + 30) ||
    (typeof claims.iat === 'number' && claims.iat > now + 30)
  ) {
    throw unauthorized('Scheduler identity is not authorized.');
  }

  const jwksResponse = await fetch(GITHUB_OIDC_ISSUER + '/.well-known/jwks', {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  if (!jwksResponse?.ok) throw unauthorized('Scheduler identity could not be verified.');
  const jwks = await jwksResponse.json().catch(() => null) as { keys?: Array<JsonWebKey & { kid?: string; alg?: string; use?: string }> } | null;
  const jwk = jwks?.keys?.find((item) => item.kid === header.kid && item.alg === 'RS256' && item.use === 'sig');
  if (!jwk) throw unauthorized('Scheduler signing key is not trusted.');

  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signedContent = new TextEncoder().encode(parts[0] + '.' + parts[1]);
    const signatureBytes = decodeBase64Url(parts[2]!);
    const signatureBuffer = new ArrayBuffer(signatureBytes.byteLength);
    new Uint8Array(signatureBuffer).set(signatureBytes);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signatureBuffer, signedContent);
    if (!valid) throw unauthorized('Scheduler signature is invalid.');
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error && (error as { status?: unknown }).status === 401) throw error;
    throw unauthorized('Scheduler signature is invalid.');
  }
}

/**
 * Accepts only a short-lived GitHub OIDC identity from the pinned main-branch
 * scheduler workflow. Legacy internal API keys remain available for controlled
 * manual operations; GitHub never receives Supabase service credentials.
 */
export async function requireKnowledgeSchedulerAuth(req: Request): Promise<void> {
  const authorization = req.headers.get('authorization')?.trim() ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  const candidate = match?.[1]?.trim();
  if (candidate && candidate.split('.').length === 3) {
    await verifyGitHubActionsToken(candidate);
    return;
  }
  const { requireInternalAuth } = await import('./auth.ts');
  await requireInternalAuth(req);
}
