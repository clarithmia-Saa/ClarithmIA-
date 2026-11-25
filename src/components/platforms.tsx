import { useId } from 'react';
import type { Translation } from '@/i18n';

export type PlatformId =
  | 'instagram' | 'tiktok' | 'x' | 'youtube' | 'support'
  | 'appstore' | 'playstore' | 'facebook' | 'linkedin' | 'webhook';
export type StatusId = 'operational' | 'syncing' | 'disconnected' | 'error';

export type IntegrationCategory = 'customer_service' | 'social_networks' | 'reviews';
export const INTEGRATION_CATEGORIES: IntegrationCategory[] = ['customer_service', 'social_networks', 'reviews'];
export const INTEGRATION_CATEGORY_LABELS: Record<IntegrationCategory, { pt: string; en: string }> = {
  customer_service: { pt: 'Integração de atendimento ao cliente', en: 'Customer service integrations' },
  social_networks: { pt: 'Integração redes sociais', en: 'Social media integrations' },
  reviews: { pt: 'Integrações de avaliação', en: 'Review integrations' },
};
export const PLATFORM_CATEGORIES: Record<PlatformId, IntegrationCategory> = {
  support: 'customer_service', webhook: 'customer_service',
  instagram: 'social_networks', tiktok: 'social_networks', x: 'social_networks',
  youtube: 'social_networks', facebook: 'social_networks', linkedin: 'social_networks',
  appstore: 'reviews', playstore: 'reviews',
};
export function integrationCategoryLabel(category: IntegrationCategory, language: 'PT' | 'EN' | 'pt' | 'en'): string {
  return INTEGRATION_CATEGORY_LABELS[category][language.toLowerCase() === 'pt' ? 'pt' : 'en'];
}


function localBrandIcon(symbol: string, alt: string, viewBox = '0 0 24 24') {
  return function LocalBrandIcon({ size = 20 }: { size?: number }): JSX.Element {
    return (
      <svg width={size} height={size} viewBox={viewBox} role="img" aria-label={alt} xmlns="http://www.w3.org/2000/svg">
        <use href={`/integrations/brands.svg#${symbol}`} />
      </svg>
    );
  };
}

const InstagramIcon = localBrandIcon('instagram', 'Instagram');
const TikTokIcon = localBrandIcon('tiktok', 'TikTok');
const XIcon = localBrandIcon('x', 'X');
const YouTubeIcon = localBrandIcon('youtube', 'YouTube');
const SupportIcon = localBrandIcon('zendesk', 'Zendesk');
const AppStoreIcon = localBrandIcon('appstore', 'App Store');
function PlayStoreIcon({ size = 20 }: { size?: number }) {
  const gradientPrefix = useId().replace(/:/g, '');
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width={size} height={size} aria-label="Google Play" role="img">
      <defs>
        <linearGradient id={`${gradientPrefix}-gp-blue`} x1="218" y1="33.29" x2="42.17" y2="209.12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00a0ff" />
          <stop offset="0.01" stopColor="#00a1ff" />
          <stop offset="0.26" stopColor="#00beff" />
          <stop offset="0.51" stopColor="#00d2ff" />
          <stop offset="0.76" stopColor="#00dfff" />
          <stop offset="1" stopColor="#00e3ff" />
        </linearGradient>
        <linearGradient id={`${gradientPrefix}-gp-yellow`} x1="438.34" y1="256" x2="112.16" y2="256" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffe000" />
          <stop offset="0.41" stopColor="#ffbd00" />
          <stop offset="0.78" stopColor="#ffa500" />
          <stop offset="1" stopColor="#ff9c00" />
        </linearGradient>
        <linearGradient id={`${gradientPrefix}-gp-red`} x1="348.27" y1="296.96" x2="62.08" y2="583.15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff3a44" />
          <stop offset="1" stopColor="#c31162" />
        </linearGradient>
        <linearGradient id={`${gradientPrefix}-gp-green`} x1="72.97" y1="-87.62" x2="200.78" y2="40.19" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#32a071" />
          <stop offset="0.07" stopColor="#2da771" />
          <stop offset="0.48" stopColor="#15cf74" />
          <stop offset="0.8" stopColor="#06e775" />
          <stop offset="1" stopColor="#00f076" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradientPrefix}-gp-blue)`} d="M48.5,24.2C43.1,29.9,40,38.7,40,50.1v411.8c0,11.4,3.1,20.2,8.5,25.9l1.4,1.3L280.6,258.4v-4.8L49.9,22.9L48.5,24.2z" />
      <path fill={`url(#${gradientPrefix}-gp-yellow)`} d="M357.5,335.3l-76.9-76.9v-4.8l76.9-76.9l1.7,1l91.1,51.8c26,14.8,26,39,0,53.8l-91.1,51.8L357.5,335.3z" />
      <path fill={`url(#${gradientPrefix}-gp-red)`} d="M359.2,334.3L280.6,256L48.5,488.1c8.6,9.1,22.8,10.2,38.8,1.1L359.2,334.3" />
      <path fill={`url(#${gradientPrefix}-gp-green)`} d="M359.2,177.7L87.3,23.2c-16-9.1-30.2-8-38.8,1.1L280.6,256L359.2,177.7z" />
    </svg>
  );
}
const FacebookIcon = localBrandIcon('facebook', 'Facebook');
const LinkedInIcon = localBrandIcon('linkedin', 'LinkedIn', '0 0 448 512');

function WebhookIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Webhook">
      <path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" />
      <path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06l3.19 5.74c.54.99 1.6 1.61 2.73 1.61h.06" />
      <circle cx="20" cy="17" r="2" /><circle cx="5" cy="17" r="2" /><circle cx="12" cy="5" r="2" />
    </svg>
  );
}

export const PLATFORM_ICONS: Record<PlatformId, (props: { size?: number }) => JSX.Element> = {
  instagram: InstagramIcon, tiktok: TikTokIcon, x: XIcon, youtube: YouTubeIcon,
  support: SupportIcon, appstore: AppStoreIcon, playstore: PlayStoreIcon,
  facebook: FacebookIcon, linkedin: LinkedInIcon, webhook: WebhookIcon,
};

export function platformLabel(t: Translation, platform: PlatformId): string {
  const map: Record<PlatformId, string> = {
    instagram: t.sources.platformInstagram, tiktok: t.sources.platformTikTok,
    x: t.sources.platformX, youtube: t.sources.platformYouTube,
    support: t.sources.platformSupport, appstore: t.sources.platformAppStore,
    playstore: t.sources.platformPlayStore, facebook: t.sources.platformFacebook,
    linkedin: t.sources.platformLinkedIn, webhook: t.sources.platformWebhook,
  };
  return map[platform];
}

export function platformDesc(t: Translation, platform: PlatformId): string {
  const map: Record<PlatformId, string> = {
    instagram: t.sources.platformInstagramDesc, tiktok: t.sources.platformTikTokDesc,
    x: t.sources.platformXDesc, youtube: t.sources.platformYouTubeDesc,
    support: t.sources.platformSupportDesc, appstore: t.sources.platformAppStoreDesc,
    playstore: t.sources.platformPlayStoreDesc, facebook: t.sources.platformFacebookDesc,
    linkedin: t.sources.platformLinkedInDesc, webhook: t.sources.platformWebhookDesc,
  };
  return map[platform];
}

export function statusLabel(t: Translation, status: StatusId): string {
  const map: Record<StatusId, string> = {
    operational: t.sources.statusOperational, syncing: t.sources.statusSyncing,
    disconnected: t.sources.statusDisconnected, error: t.sources.statusError,
  };
  return map[status];
}
