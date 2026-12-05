export type EuropePmcReusePolicy = 'abstract_allowed' | 'metadata_only';

/**
 * Conservative allowlist for commercial reuse of Europe PMC abstracts.
 * Unknown licenses and licenses with non-commercial, no-derivatives or
 * share-alike obligations remain metadata-only pending a dedicated review.
 */
export function europePmcAbstractReusePolicy(license?: string | null): EuropePmcReusePolicy {
  const normalized = license?.trim().toUpperCase().replace(/-/g, ' ');
  return normalized && /^(CC0(?: 1\\.0)?|CC BY(?: (?:2\\.0|2\\.5|3\\.0|4\\.0))?)$/.test(normalized)
    ? 'abstract_allowed'
    : 'metadata_only';
}
