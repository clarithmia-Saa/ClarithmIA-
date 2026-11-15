# Reports and Dashboard — flat card surfaces and export pills

Branch: `test/vercel-multitenant`

## Requested visual adjustments
- Reports metric icons: remove any remaining icon background, border, ring, and glow; retain clean vector glyphs and semantic colors.
- Reports CSV/PDF actions: use fully rounded pill buttons with restrained translucent fills and subtle borders; CSV uses a soft teal tint and PDF a quiet metallic neutral tint.
- Dashboard and Reports cards: replace gradient interiors with a uniform near-black `#050607`, matching the Sources reference. Preserve the established rounded geometry and graphite/silver metallic borders.
- Dashboard KPI card decorative surface overlays are removed so the card fill reads as flat black.

## Explicitly excluded
Sources is not modified. No changes to Dashboard/Reports data, APIs, authorization, exports, navigation, global page gradient, or database. `main` remains untouched.
