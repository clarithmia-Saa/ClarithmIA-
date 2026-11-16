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

Set `OAUTH_PROVIDER_CONFIG` to a JSON object in Vercel. Replace placeholders in the Vercel
dashboard; do not commit real credentials:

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
      "https://www.googleapis.com/auth/youtube.readonly"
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

The YouTube scope above is read-only. Request additional scopes only when a shipped feature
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
