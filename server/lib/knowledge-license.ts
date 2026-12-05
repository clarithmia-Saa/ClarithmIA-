export type EuropePmcReusePolicy = 'abstract_allowed' | 'metadata_only';

/**
 * Conservative allowlist for commercial reuse of Europe PMC abstracts.
 * Unknown licenses and licenses with non-commercial, no-derivatives or
 * share-alike obligations remain metadata-only pending a dedicated review.
 */
export function europePmcAbstractReusePolicy(license?: string | null): EuropePmcReusePolicy {
  const normalized = license?.trim().toUpperCase().replace(/-/g, ' ');
  return normalized && /^(CC0(?: 1\.0)?|CC BY(?: (?:2\.0|2\.5|3\.0|4\.0))?)$/.test(normalized)
    ? 'abstract_allowed'
    : 'metadata_only';
}

export type LicensedAbstractRecord = {
  external_id: string;
  title: string;
  abstract: string | null;
  license_name: string | null;
  reuse_policy: EuropePmcReusePolicy;
  content_hash: string;
  metadata: Record<string, unknown>;
};

/**
 * Preserve a previously licensed abstract when a refresh omits it and omits
 * the license. An explicit restrictive/unknown license always overrides the
 * old permission and must not retain the old abstract.
 */
export function preserveLicensedAbstract<T extends LicensedAbstractRecord>(
  incoming: T,
  existing?: { abstract: string | null; license_name: string | null; reuse_policy: string | null }
): T {
  const existingLicenseAllowsReuse = Boolean(
    existing?.abstract &&
    existing.license_name &&
    existing.reuse_policy === 'abstract_allowed' &&
    europePmcAbstractReusePolicy(existing.license_name) === 'abstract_allowed'
  );
  if (!existingLicenseAllowsReuse || incoming.abstract) return incoming;

  const incomingLicenseIsMissing = incoming.license_name === null;
  const incomingLicenseAllowsReuse = incoming.reuse_policy === 'abstract_allowed';
  if (!incomingLicenseIsMissing && !incomingLicenseAllowsReuse) return incoming;

  // Prefer the refreshed explicit license; otherwise retain the prior verified license.
  const licenseName = incoming.license_name ?? existing!.license_name!;
  return {
    ...incoming,
    abstract: existing!.abstract,
    license_name: licenseName,
    reuse_policy: 'abstract_allowed',
    content_hash: incoming.external_id + ':' + incoming.title + ':' + existing!.abstract,
    metadata: { ...incoming.metadata, licenseName, abstractStored: true, abstractPreservedFromPriorLicensedRecord: true },
  } as T;
}
