# Integration brand assets

Branch: `test/vercel-multitenant`

## Standard
- Third-party integration marks are kept in local project assets and rendered through the shared `PLATFORM_ICONS` registry.
- Reuse the same component in Discover, Connected, the connection picker, and integration hero surfaces; do not introduce per-screen logo copies or runtime logo CDNs.
- Preserve each provider's recognizable mark and its established container treatment. Zendesk uses its black mark on a white tile.
- Google Play continues to use the exact SVG supplied by the project owner.
- Webhook is a ClarithmIA integration primitive, not a third-party brand; its custom vector remains appropriate.
- New third-party integrations must include a correctly attributed local brand mark before appearing in the catalog.

## Provenance and licensing
- Instagram, TikTok, X, YouTube, Zendesk, App Store, and Facebook: Simple Icons SVGs from https://github.com/simple-icons/simple-icons (CC0 1.0; trademarks remain the property of their respective owners).
- LinkedIn: Font Awesome Free brand SVG from https://github.com/FortAwesome/Font-Awesome (CC BY 4.0; Font Awesome attribution/license notice retained in the source project history; Font Awesome is not affiliated with LinkedIn).
- Google Play: exact SVG supplied by the project owner in the ClarithmIA conversation.
- Brand artwork is served from the app's own `public/integrations/brands.svg`; no external logo request is needed at runtime.

## Scope
Presentation-only. No OAuth behavior, provider identifiers, APIs, database schema/data, Supabase configuration, or serverless routes are changed.
