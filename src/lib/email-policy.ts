/**
 * Email syntax validation shared by authentication forms.
 * Personal and corporate domains are both valid identity addresses.
 */
export function isValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}
