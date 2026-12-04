# Dashboard — visual parity with Reports atmospheric gradient

Branch: `test/vercel-multitenant`
Base: `cf93be16e7f6ea11ea0a66aab9938f6af69fd4c4`

## Scope

Apply the approved Reports visual language to Dashboard Analytics only:
- subtle blurred deep-blue haze at the beginning/top and end/bottom;
- near-black middle, avoiding a flat global dark-mode slab;
- rounded KPI and analytics cards;
- graphite metallic gradient borders with silver-gray predominance;
- refined KPI hierarchy, icon containers, chart surfaces and integration information;
- mobile-specific spacing/radii and reduced-motion support.

## Preserved

No changes to Dashboard data fetching, tenant authorization, API, calculations, chart data, navigation, or integration actions. No CSV/PDF changes. No global shell/sidebar/header restyling. No Supabase migrations or database changes. `main` remains untouched.

## Validation

Check desktop and mobile; confirm the blue haze is visible at the top and bottom, central region remains almost black, metallic graphite borders remain subtle, and labels/values retain sufficient contrast. CI and multitenant Preview must pass on the exact commit before acceptance.
