# OAuth provider configuration

The shared OAuth engine reads a server-only JSON object from `OAUTH_PROVIDER_CONFIG`.
Never put client secrets in frontend variables (`VITE_*`), source control, browser storage,
or integration `config`. Configure this variable as an encrypted/sensitive Vercel environment
variable for the Preview environment and the `test/vercel-multitenant` branch.

## YouTube (Google OAuth)

Register a Web application OAuth client in Google Cloud Console. Add the exact redirect URI
for the ClarithmIA Preview deployment to the OAuth client's authorized redirect URIs:

`https://<preview-host>/api/integrations/oauth/callback/youtube`

For a stable shared Preview URL, use the Preview alias assigned to the branch. The redirect URI
must match exactly in Google Cloud Console and the JSON below. Do not use a deployment-specific
URL that changes on every build.

The backend accepts either (a) the Google-downloaded OAuth Client JSON for a **Web application**
(the object with a top-level `web` key), or (b) the ClarithmIA canonical provider map below.
For the native Google file, paste its complete JSON contents into the Vercel variable; the
server extracts `client_id`, `client_secret`, `auth_uri`, `token_uri`, and the first
`redirect_uris` entry, then applies the YouTube read-only scope and offline-consent parameters.
The redirect URI in the downloaded file must be the exact Preview callback registered in Google
Cloud Console. Desktop/Installed and Service Account JSON files are not accepted for this flow.

Alternatively, set `OAUTH_PROVIDER_CONFIG` to the canonical JSON object below. Replace
placeholders in the Vercel dashboard; do not commit real credentials:

```json
{
  "youtube": {
    "authorizationUrl": "https://accounts.google.com/o/oauth2/v2/auth",
    "tokenUrl": "https://oauth2.googleapis.com/token",
    "refreshUrl": "https://oauth2.googleapis.com/token",
    "revokeUrl": "https://oauth2.googleapis.com/revoke",
    "clientId": "<GOOGLE_OAUTH_CLIENT_ID>",
    "clientSecret": "<GOOGLE_OAUTH_CLIENT_SECRET>",
    "redirectUri": "https://<preview-host>/api/integrations/oauth/callback/youtube",
    "scopes": [
      "https://www.googleapis.com/auth/youtube.force-ssl"
    ],
    "extraParams": {
      "access_type": "offline",
      "prompt": "consent",
      "include_granted_scopes": "true"
    },
    "tokenAuthMethod": "client_secret_post"
  }
}
```

The YouTube comment-reading scope above also permits editing and deleting comments/captions under Google's scope model. ClarithmIA uses it only for reading comments. Request additional scopes only when a shipped feature
requires them and after reviewing Google's verification and restricted/sensitive-scope rules.

## Other providers

The same object can contain additional provider keys (`x`, `zendesk`, `instagram`,
`facebook`, `tiktok`, `linkedin`, `appstore`, `playstore`) when the provider supports
OAuth. Each provider needs its own authorization endpoint, token endpoint, client ID/secret,
exact callback URI, scopes and any provider-specific parameters. Refresh and revocation URLs
are optional and should only be set when the provider documents support for them.

## Release checklist

1. Configure the encrypted variable for Preview / `test/vercel-multitenant` only.
2. Confirm the Google OAuth consent screen, authorized domain, test users and redirect URI.
3. Redeploy Preview after changing environment variables.
4. Test a real Google account: consent, callback state single-use, PKCE exchange, encrypted
   access/refresh token persistence, tenant-scoped status, and reconnect after token expiry.
5. Do not copy Preview credentials into Production until the Preview flow is verified and
   Production redirect URI / consent-screen settings have been approved.


## Provider onboarding standard

Every new OAuth provider must ship a server-side configuration adapter that accepts the
provider's documented native credential export (when one exists) and normalizes it into the
ClarithmIA canonical contract. Keep provider-specific parsing out of frontend code and endpoint
handlers. Validate required endpoints, client credentials, callback URI, scopes and auth method;
never log or echo secrets. Add fixtures based on sanitized native provider examples and tests for
both native and canonical formats, malformed files, missing redirect URIs, and unsupported
credential types before enabling the provider in Connect.
