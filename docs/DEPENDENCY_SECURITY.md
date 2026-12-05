# Dependency security overrides

The project keeps npm's dependency audit enabled in CI. The root overrides in
`package.json` pin two transitive dependency lines to patched releases:

- `cross-spawn@7.1.2`: replaces the vulnerable 7.1.0 resolution.
- `minimatch@11.0.9` for dependency ranges `>=7.0.0 <11.0.8`: replaces the vulnerable 10.2.6 nested under the TypeScript ESLint parser. The separate legacy `minimatch@3` line remains unchanged because it is outside the affected range.

When changing either override, regenerate and commit `package-lock.json` with the same npm major version used by CI, then verify `npm ci`, `npm audit --audit-level=high`, tests, typechecks and build. Do not bypass the audit or relax its severity threshold.
