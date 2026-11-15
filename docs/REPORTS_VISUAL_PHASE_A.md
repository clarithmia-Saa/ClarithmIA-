# Reports visual refinement — top/bottom blue haze and graphite cards

Branch: `test/vercel-multitenant`
Base: `2b44902b41bb9ed5b0e3454312d54bbf518ccbe1`

## Requested visual direction

- Keep a subtle, blurred deep-blue atmosphere at the beginning/top of the Reports page.
- Let the middle fall into near-black, without a flat, visually heavy dark-mode slab.
- Add a matching subtle blue haze at the end/bottom of the page.
- Give cards the more circular radius language used by Dashboard.
- Use a predominantly metallic-gray border with a graphite gradient.
- Improve metric information hierarchy: label, value, note, icon container, spacing and numeric alignment.

## Implementation details

- All background effects remain scoped to `.reports-view`; no global theme or Dashboard CSS is changed.
- Cards/panels use a layered graphite surface and metallic gradient border, rounded 20–23px.
- Metric typography and icon containers have more deliberate hierarchy and spacing.
- Mobile receives a slightly tighter radius and adjusted padding.
- No data fetching, chart logic, CSV/PDF export, API or database code is changed.

## Validation checklist

- Check top, middle and bottom of a long Reports page on mobile and desktop.
- Ensure the lower blue haze is visible after scrolling to the end.
- Confirm card border is metallic graphite rather than bright silver.
- Check text contrast, especially small explanatory notes.
- Run CI and multitenant Preview for the exact resulting SHA.
