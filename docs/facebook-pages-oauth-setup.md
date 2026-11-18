# Facebook Pages OAuth — Stage 1 foundation

This document records the configuration contract for the ClarithmIA Facebook Pages connector. It is intentionally separate from the Instagram connector and its unified Instagram Login configuration.

## Selected authentication approach

Use the existing **Meta App** that already hosts the ClarithmIA Instagram product, provided that Facebook Login is enabled/configured in that same app. Do not create a second Meta App by default. The App ID and App Secret can be shared at the Meta-app level, but the Facebook integration must use its own Facebook Login OAuth authorization-code flow, callback, scopes, Graph API operations, and token records. Do not reuse the Instagram Login flow, Instagram Unified Login identifier, Instagram redirect URI, or Instagram-issued token as if they were Facebook credentials.

The app can be shared with other Meta products only if the corresponding product configuration and permissions are independently enabled. The Facebook connector must keep its own OAuth routes, scopes, token handling, and account metadata.

This is not the Facebook Business Extension (FBE) / Business Login onboarding flow. FBE is a separate product with additional setup and review requirements and is not needed for the initial read-only Pages feedback connector.

## Planned server environment variables

All values are backend-only Vercel environment variables:

- `META_APP_ID`: App-level Meta App ID for the existing app already used by ClarithmIA's Instagram integration.
- `META_APP_SECRET`: App Secret for that same Meta app. These are shared Meta-app credentials, not Instagram-specific login identifiers. Never expose the secret to the browser, logs, source control, or client-side environment variables.
- `PUBLIC_APP_URL`: canonical HTTPS origin of the ClarithmIA frontend, used as the exact `postMessage` target origin.
- `FACEBOOK_OAUTH_REDIRECT_URI`: exact absolute callback URL registered in Meta: `https://<production-host>/api/auth/facebook/callback`.

The callback route is implemented on the feature branch but must be deployed before registering it for production use.

## Initial permissions to request

For the first read-only Pages feedback use case, request only the permissions needed:

- `pages_show_list` — discover Pages the authorizing person can access.
- `pages_read_engagement` — read Page-owned content and engagement data allowed by Meta.
- `pages_read_user_content` — read user-generated content on a Page, subject to Meta's access rules and review.

Do not request publishing, messaging, advertising, business management, or insights permissions in the initial scope unless a separately approved feature requires them. Meta App Review / Advanced Access may be required before customers outside app roles can use certain permissions.

## Meta for Developers configuration checklist

1. Open the **same Meta app** already used by ClarithmIA's Instagram integration. Confirm its **Meta App ID** in App Settings > Basic; this is the app-level ID, not an Instagram Login product identifier.
2. In that same app, add/configure the **Facebook Login** product/use case for a web application if it is not already present.
3. Enable the web OAuth flow and authorization-code response.
4. Register the exact value of `FACEBOOK_OAUTH_REDIRECT_URI` in the app's valid OAuth redirect URI list.
5. Set the app domains and website URL to the actual ClarithmIA production domain.
6. Keep the app in Development mode while testing with app roles. Before public customer access, complete the applicable App Review / Advanced Access and business verification requirements.
7. Store the App Secret only in Vercel server-side environment variables for Preview/Production as appropriate.

## Security and implementation requirements for Stage 2

- Generate and validate a cryptographically random, one-time OAuth `state` bound to the authenticated ClarithmIA user and organization.
- Use authorization-code flow; never return access tokens in browser URLs or local storage.
- Exchange the code server-side using the App Secret.
- Validate callback origin/redirect URI and prevent open redirects.
- Store user and Page tokens only through the existing encrypted integration-secret storage.
- Keep the Facebook provider identifier `facebook`; do not write credentials into public `config` metadata.
- Fetch the authorized Page list server-side and let the user explicitly select which Page(s) to connect.
- Keep tenant ownership checks on every start, callback, page-selection, and disconnect operation.

## Official Meta references

- Facebook Login manual authorization flow: https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/
- Facebook Login access tokens: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/
- Pages API reference and Page-owned content permission requirements: https://developers.facebook.com/docs/graph-api/reference/page/
- User accounts edge (Page discovery): https://developers.facebook.com/docs/graph-api/reference/user/accounts/

## Stage 1 status and outstanding external inputs

The repository now documents the server-side configuration contract and proposed callback path, assuming the existing Instagram Meta App is also configured for Facebook Login. Shared app credentials are named `META_APP_ID` and `META_APP_SECRET`; the Facebook redirect remains separate. This does **not** prove that the Meta app is configured, that App Review is approved, that Vercel variables are present, or that the callback endpoint exists.

Before Stage 2 can be completed, confirm the actual Meta App ID and production ClarithmIA domain. Never send the App Secret in chat; add it directly to Vercel environment variables.
