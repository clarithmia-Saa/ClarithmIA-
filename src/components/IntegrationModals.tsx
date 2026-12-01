import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Translation } from '@/i18n';
import { Icon } from '@/components/icons';
import { PLATFORM_ICONS, platformDesc, platformLabel, INTEGRATION_CATEGORIES, PLATFORM_CATEGORIES, integrationCategoryLabel, type PlatformId } from '@/components/platforms';
import { getAuthToken, supabase } from '@/lib/supabase';

type FieldId = keyof Translation['integrations']['fields'];
type FieldKind = 'text' | 'secret' | 'textarea';
type FieldDef = { id: FieldId; kind: FieldKind; suffix?: string };
type Phase = 'form' | 'testing' | 'success';

type SuccessDetails = {
  accepted?: number;
  persistedTo?: string;
  requestId?: string;
  connector: string;
  timestamp?: string;
};

const IM_SCHEMAS: Record<PlatformId, FieldDef[]> = {
  support: [
    { id: 'subdomain', kind: 'text', suffix: '.zendesk.com' },
    { id: 'email', kind: 'text' },
    { id: 'apiToken', kind: 'secret' },
  ],
  appstore: [
    { id: 'issuerId', kind: 'text' },
    { id: 'keyId', kind: 'text' },
    { id: 'appId', kind: 'text' },
    { id: 'privateKey', kind: 'textarea' },
  ],
  playstore: [
    { id: 'packageName', kind: 'text' },
    { id: 'serviceAccount', kind: 'textarea' },
  ],
  x: [],
  instagram: [],
  tiktok: [
    { id: 'clientKey', kind: 'text' },
    { id: 'clientSecret', kind: 'secret' },
  ],
  youtube: [],
  facebook: [],
  linkedin: [
    { id: 'organizationId', kind: 'text' },
    { id: 'accessToken', kind: 'secret' },
  ],
  webhook: [
    { id: 'secretKey', kind: 'secret' },
  ],
};

const IM_MIN_LENGTH_FIELDS: FieldId[] = [
  'apiToken',
  'apiKey',
  'apiSecret',
  'bearerToken',
  'accessToken',
  'clientKey',
  'clientSecret',
  'keyId',
  'secretKey',
];

function imValidate(t: Translation, id: FieldId, value: string): string {
  const im = t.integrations;
  const v = value.trim();
  if (v.length === 0) return im.errRequired;
  if (id === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return im.errEmail;
  if (id === 'subdomain' && !/^[a-z0-9-]+$/i.test(v)) return im.errSubdomain;
  if ((id === 'appId' || id === 'accountId' || id === 'pageId') && !/^\d+$/.test(v)) return im.errDigits;
  if (IM_MIN_LENGTH_FIELDS.includes(id) && v.length < 8) return im.errShort;
  if ((id === 'privateKey' || id === 'serviceAccount') && v.length < 20) return im.errShort;
  return '';
}

function useModalBehavior(onEscape: () => void, active: boolean) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && active) onEscape();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [active, onEscape]);
}

export function SourcePickerModal({
  t,
  connected,
  onClose,
  onSelect,
}: {
  t: Translation;
  connected: Set<PlatformId>;
  onClose: () => void;
  onSelect: (platform: PlatformId) => void;
}) {
  useModalBehavior(onClose, true);
  return createPortal(
    <div
      className="im-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="im-dialog" role="dialog" aria-modal="true" aria-labelledby="im-picker-title">
        <div className="im-head">
          <div>
            <h2 id="im-picker-title">{t.sources.modalTitle}</h2>
            <p>{t.sources.modalSubtitle}</p>
          </div>
          <button type="button" className="im-icon-btn" aria-label={t.integrations.cancel} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="im-options">
          {INTEGRATION_CATEGORIES.map((category) => {
            const categoryPlatforms = (t.sources.availableSources as readonly PlatformId[]).filter((platform) => PLATFORM_CATEGORIES[platform] === category);
            if (!categoryPlatforms.length) return null;
            return <section className="im-category" key={category}>
              <h3>{integrationCategoryLabel(category, t.language)}</h3>
              {categoryPlatforms.map((platform) => {
                const PlatformIcon = PLATFORM_ICONS[platform];
                const isConnected = connected.has(platform);
                return (
                  <button key={platform} type="button" className={`im-option ${isConnected ? 'done' : ''}`} disabled={isConnected} onClick={() => onSelect(platform)}>
                    <span className={`source-platform-icon ${platform}`}><PlatformIcon size={22} /></span>
                    <span className="im-option-text"><strong>{platformLabel(t, platform)}</strong><small>{platformDesc(t, platform)}</small></span>
                    <span className={`im-option-badge ${isConnected ? 'done' : ''}`}>{isConnected ? <><Icon name="check" size={12} /> {t.sources.modalConnected}</> : <><Icon name="plus" size={12} /> {t.sources.connect}</>}</span>
                  </button>
                );
              })}
            </section>;
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}


type IntegrationAccount = {
  id: string;
  provider: string;
  display_name: string;
  status: 'connected' | 'disconnected' | 'error' | 'pending';
  external_account_id: string | null;
  config?: Record<string, unknown>;
  created_at?: string;
};

export function IntegrationAccountsModal({
  t,
  platform,
  onClose,
  onChanged,
  onAdd,
}: {
  t: Translation;
  platform: PlatformId;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onAdd: () => void;
}) {
  useModalBehavior(onClose, true);
  const [accounts, setAccounts] = useState<IntegrationAccount[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [workspaceAiDefault, setWorkspaceAiDefault] = useState(false);
  const [pagePickerId, setPagePickerId] = useState<string | null>(null);
  const [loadingPages, setLoadingPages] = useState(false);
  const [pageSelectionError, setPageSelectionError] = useState<string | null>(null);
  const [availablePages, setAvailablePages] = useState<Array<{ id: string; name: string; category?: string | null; connected?: boolean }>>([]);
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const pt = t.language === 'PT';
  const provider = platform === 'support' ? 'zendesk' : platform;

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch('/api/integrations', {
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      const { data: auth } = await supabase.auth.getUser();
      if (auth.user) {
        const { data: memberships } = await supabase.from('organization_members').select('organization_id').eq('user_id', auth.user.id);
        if (memberships?.length === 1) {
          const { data: prefs } = await supabase.from('inbox_workspace_settings').select('default_ai_reply_enabled').eq('organization_id', memberships[0].organization_id).maybeSingle();
          setWorkspaceAiDefault(prefs?.default_ai_reply_enabled === true);
        }
      }
      const rows = (Array.isArray(data?.integrations) ? data.integrations : [])
        .filter((row: IntegrationAccount) => row.provider === provider) as IntegrationAccount[];
      setAccounts(rows);
      setNames(Object.fromEntries(rows.map((row) => [row.id, row.display_name])));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [provider]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function syncAccount(account: IntegrationAccount) {
    if ((provider !== 'youtube' && provider !== 'instagram' && provider !== 'facebook' && provider !== 'x') || syncingId) return;
    setSyncingId(account.id);
    setSyncMessage(null);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/connectors/${provider}?integrationId=${encodeURIComponent(account.id)}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const code = data?.error?.code;
        if (provider === 'x' && code === 'X_API_CREDITS_DEPLETED') {
          throw new Error(pt
            ? 'Os créditos da API do X acabaram. A conta continua conectada; adicione créditos no X Developer Console para sincronizar novamente.'
            : 'The X API credits are depleted. Your account is still connected; add credits in the X Developer Console to sync again.');
        }
        throw new Error(data?.error?.message || code || `HTTP ${response.status}`);
      }
      const counts = data?.sync?.counts;
      setSyncMessage(provider === 'x'
        ? pt
          ? `Sincronização concluída: ${counts?.persisted ?? 0} publicações e menções salvas de ${counts?.fetched ?? 0} registros recebidos.`
          : `Sync completed: ${counts?.persisted ?? 0} posts and mentions saved from ${counts?.fetched ?? 0} fetched.`
        : pt
          ? `Sincronização concluída: ${counts?.persisted ?? 0} comentários salvos de ${counts?.fetched ?? 0} recebidos.`
          : `Sync completed: ${counts?.persisted ?? 0} comments saved from ${counts?.fetched ?? 0} fetched.`);
      await loadAccounts();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingId(null);
    }
  }

  async function openFacebookPagePicker(account: IntegrationAccount) {
    setPagePickerId(account.id);
    setLoadingPages(true);
    setPageSelectionError(null);
    setError(null);
    setAvailablePages([]);
    setSelectedPageIds([]);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/integrations/oauth/facebook-pages?integrationId=${encodeURIComponent(account.id)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || data?.error?.code || `HTTP ${response.status}`);
      const pages = Array.isArray(data?.pages) ? data.pages : [];
      setAvailablePages(pages);
      setSelectedPageIds(pages.filter((page: { connected?: boolean }) => page.connected).map((page: { id: string }) => page.id));
      if (pages.length === 0) {
        setPageSelectionError(pt
          ? 'A Meta não retornou Páginas disponíveis para esta conta. Verifique se o perfil tem acesso às Páginas e se a permissão de listagem foi concedida no Login para Empresas.'
          : 'Meta returned no available Pages for this account. Check the profile Page access and whether Page listing permission was granted in Business Login.');
      }
    } catch (err) {
      setPageSelectionError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingPages(false);
    }
  }

  async function saveFacebookPages() {
    if (!pagePickerId) return;
    if (selectedPageIds.length === 0) {
      setPageSelectionError(pt ? 'Selecione pelo menos uma Página antes de conectar.' : 'Select at least one Page before connecting.');
      return;
    }
    setPageSelectionError(null);
    setBusyId(pagePickerId);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/integrations/oauth/facebook-pages?integrationId=${encodeURIComponent(pagePickerId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ pageIds: selectedPageIds }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      setPagePickerId(null);
      await loadAccounts();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function renameAccount(account: IntegrationAccount) {
    const displayName = (names[account.id] ?? '').trim();
    if (!displayName || displayName.length > 100 || displayName === account.display_name) return;
    setBusyId(account.id);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/integrations?id=${encodeURIComponent(account.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ displayName }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      await loadAccounts();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleAiReply(account: IntegrationAccount, enabled: boolean) {
    setBusyId(account.id);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/integrations?id=${encodeURIComponent(account.id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ config: { ...(account.config ?? {}), ai_reply_enabled: enabled } }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      await loadAccounts();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function disconnectAccount(account: IntegrationAccount) {
    const confirmed = window.confirm(pt
      ? `Desconectar a conta "${account.display_name}"? As credenciais locais serão apagadas e o histórico será preservado.`
      : `Disconnect "${account.display_name}"? Local credentials will be cleared and history preserved.`);
    if (!confirmed) return;
    setBusyId(account.id);
    setError(null);
    try {
      const token = await getAuthToken();
      const response = await fetch(`/api/integrations?id=${encodeURIComponent(account.id)}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || `HTTP ${response.status}`);
      await loadAccounts();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  const statusText = (status: IntegrationAccount['status']) => ({
    connected: pt ? 'Conectada' : 'Connected',
    disconnected: pt ? 'Desconectada' : 'Disconnected',
    error: pt ? 'Com erro' : 'Error',
    pending: pt ? 'Pendente' : 'Pending',
  })[status];

  return createPortal(
    <div className="im-overlay im-accounts-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="im-dialog" role="dialog" aria-modal="true" aria-labelledby="im-accounts-title">
        <div className="im-head">
          <div>
            <h2 id="im-accounts-title">{pt ? 'Contas conectadas' : 'Connected accounts'}</h2>
            <p>{pt ? 'Gerencie cada conta individualmente neste provedor.' : 'Manage each account connected to this provider.'}</p>
          </div>
          <button type="button" className="im-icon-btn" aria-label={t.integrations.cancel} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="im-options" aria-live="polite">
          {loading ? (
            <p>{pt ? 'Carregando contas...' : 'Loading accounts...'}</p>
          ) : accounts.length === 0 ? (
            <p>{pt ? 'Nenhuma conta encontrada.' : 'No accounts found.'}</p>
          ) : accounts.map((account) => (
            <div key={account.id} className="im-option" style={{ alignItems: 'stretch', cursor: 'default' }}>
              {provider === 'youtube' && (() => {
                const rawAvatar = typeof account.config?.youtube_channel_avatar_url === 'string' ? account.config.youtube_channel_avatar_url : '';
                let avatar = '';
                try {
                  const parsed = new URL(rawAvatar);
                  if (parsed.protocol === 'https:' && (parsed.hostname.endsWith('.googleusercontent.com') || parsed.hostname.endsWith('.ggpht.com'))) avatar = rawAvatar;
                } catch { /* Ignore invalid provider image URLs. */ }
                return <div style={{ width: 52, height: 52, flex: '0 0 52px', borderRadius: '50%', overflow: 'hidden', background: '#20272b', display: 'grid', placeItems: 'center' }}>
                  {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name="appWindow" size={22} />}
                </div>;
              })()}
              <div className="im-option-text" style={{ flex: 1, minWidth: 0 }}>
                <strong>{provider === 'youtube' && typeof account.config?.youtube_channel_title === 'string' ? account.config.youtube_channel_title : account.display_name}</strong>
                {provider === 'youtube' && typeof account.config?.youtube_channel_custom_url === 'string' && <small>{account.config.youtube_channel_custom_url}</small>}
                <small>
                  {account.external_account_id
                    ? `${account.external_account_id} · ${statusText(account.status)}`
                    : statusText(account.status)}
                </small>
                <input
                  className="im-input"
                  aria-label={pt ? 'Nome da conta' : 'Account name'}
                  placeholder={pt ? 'Nome para identificar esta conta' : 'Nome personalizado'}
                  value={names[account.id] ?? account.display_name}
                  maxLength={100}
                  onChange={(e) => setNames((prev) => ({ ...prev, [account.id]: e.target.value }))}
                  style={{ marginTop: 8 }}
                />
              </div>
              <div className="im-account-actions" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <button type="button" className="im-btn ghost" disabled={busyId === account.id} aria-pressed={account.config?.ai_reply_enabled === undefined ? workspaceAiDefault : account.config.ai_reply_enabled === true} onClick={() => void toggleAiReply(account, !(account.config?.ai_reply_enabled === undefined ? workspaceAiDefault : account.config.ai_reply_enabled === true))}>
                  {(account.config?.ai_reply_enabled === undefined ? workspaceAiDefault : account.config.ai_reply_enabled === true)
                    ? (pt ? (account.config?.ai_reply_enabled === undefined ? 'Resposta IA: ativada · padrão Workspace' : 'Resposta IA: ativada') : (account.config?.ai_reply_enabled === undefined ? 'AI replies: on · Workspace default' : 'AI replies: enabled'))
                    : (pt ? (account.config?.ai_reply_enabled === undefined ? 'Resposta IA: desativada · padrão Workspace' : 'Resposta IA: desativada') : (account.config?.ai_reply_enabled === undefined ? 'AI replies: off · Workspace default' : 'AI replies: disabled'))}
                </button>
                {provider === 'facebook' && account.config?.facebook_page_selection_required === true && (
                  <button type="button" className="im-btn ghost" disabled={busyId === account.id} onClick={() => void openFacebookPagePicker(account)}>
                    {pt ? 'Selecionar Páginas' : 'Select Pages'}
                  </button>
                )}
                {(provider === 'youtube' || provider === 'instagram' || provider === 'facebook' || provider === 'x') && account.status === 'connected' && (
                  <button type="button" className="im-btn ghost" disabled={syncingId !== null} onClick={() => void syncAccount(account)}>
                    {syncingId === account.id ? (pt ? 'Sincronizando...' : 'Syncing...') : (pt ? 'Sincronizar agora' : 'Sync now')}
                  </button>
                )}
                <button type="button" className="im-btn ghost" disabled={busyId === account.id || (names[account.id] ?? account.display_name).trim() === account.display_name} onClick={() => void renameAccount(account)}>
                  {pt ? 'Salvar nome' : 'Save name'}
                </button>
                {account.status !== 'disconnected' && (
                  <button type="button" className="im-btn ghost" disabled={busyId === account.id} onClick={() => void disconnectAccount(account)}>
                    {pt ? 'Desconectar' : 'Disconnect'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {pagePickerId && (
          <div className="im-alert-notice" style={{ display: 'block', marginTop: 12 }}>
            <strong>{pt ? 'Escolha as Páginas do Facebook' : 'Choose Facebook Pages'}</strong>
            <p>{pt ? 'Selecione as Páginas que deseja conectar ao ClarithmIA.' : 'Select the Pages you want to connect to ClarithmIA.'}</p>
            {loadingPages ? (
              <p role="status">{pt ? 'Buscando suas Páginas na Meta...' : 'Loading your Pages from Meta...'}</p>
            ) : availablePages.length === 0 ? (
              <p>{pageSelectionError ?? (pt ? 'Nenhuma Página disponível foi encontrada.' : 'No available Pages were found.')}</p>
            ) : (
              <>
                <p>{pt ? `${selectedPageIds.length} de ${availablePages.length} selecionada(s)` : `${selectedPageIds.length} of ${availablePages.length} selected`}</p>
                {availablePages.map((page) => (
                  <label key={page.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0' }}>
                    <input type="checkbox" checked={selectedPageIds.includes(page.id)} onChange={(event) => {
                      setPageSelectionError(null);
                      setSelectedPageIds((current) => event.target.checked ? [...current, page.id] : current.filter((id) => id !== page.id));
                    }} />
                    <span>{page.name}{page.category ? <small style={{ display: 'block' }}>{page.category}</small> : null}{page.connected ? <small style={{ display: 'block' }}>{pt ? 'Já conectada' : 'Already connected'}</small> : null}</span>
                  </label>
                ))}
              </>
            )}
            {pageSelectionError && availablePages.length > 0 && <p className="im-error" role="alert">{pageSelectionError}</p>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="im-btn ghost" onClick={() => setPagePickerId(null)}>{pt ? 'Cancelar' : 'Cancel'}</button>
              <button type="button" className="im-btn primary" disabled={loadingPages || availablePages.length === 0 || busyId !== null} onClick={() => void saveFacebookPages()}>
                {busyId === pagePickerId ? (pt ? 'Conectando...' : 'Connecting...') : (pt ? `Conectar (${selectedPageIds.length})` : `Connect (${selectedPageIds.length})`)}
              </button>
            </div>
          </div>
        )}
        {syncMessage && <p className="im-success" role="status">{syncMessage}</p>}
        {error && <p className="im-error" role="alert">{error}</p>}
        <div className="im-actions">
          <button type="button" className="im-btn ghost" onClick={onClose}>{t.integrations.cancel}</button>
          <button type="button" className="im-btn primary" onClick={onAdd}>
            <Icon name="plus" size={15} /> {pt ? 'Adicionar outra conta' : 'Add another account'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ConnectSourceModal({
  t,
  platform,
  mode,
  onClose,
  onConnected,
}: {
  t: Translation;
  platform: PlatformId;
  mode: 'connect' | 'configure';
  onClose: () => void;
  onConnected: (platform: PlatformId, metadata?: { count?: string; lastSync?: string; integrationId?: string }) => void;
}) {
  const im = t.integrations;
  const pt = t.language === 'PT';
  const fields = IM_SCHEMAS[platform];
  const isYoutubeOAuth = platform === 'youtube';
  const isInstagramOAuth = platform === 'instagram';
  const isFacebookOAuth = platform === 'facebook';
  const isXOAuth = platform === 'x';
  const isProviderOAuth = isYoutubeOAuth || isInstagramOAuth || isFacebookOAuth || isXOAuth;
  const oauthProvider: 'youtube' | 'instagram' | 'facebook' | 'x' = isXOAuth ? 'x' : isInstagramOAuth ? 'instagram' : isFacebookOAuth ? 'facebook' : 'youtube';
  const name = platformLabel(t, platform);
  const PlatformIcon = PLATFORM_ICONS[platform];
  const platformKey: string = platform;

  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [phase, setPhase] = useState<Phase>('form');
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [oauthFallbackUrl, setOauthFallbackUrl] = useState<string | null>(null);
  const [successDetails, setSuccessDetails] = useState<SuccessDetails | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [webhookEndpoint, setWebhookEndpoint] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const firstField = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  const webhookEndpointUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/api/webhooks/incoming`
    : '/api/webhooks/incoming';

  useModalBehavior(handleCancel, phase !== 'testing');

  useEffect(() => {
    const id = window.setTimeout(() => firstField.current?.focus(), 80);
    return () => {
      window.clearTimeout(id);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  function handleCancel() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    onClose();
  }

  function setValue(id: FieldId, value: string) {
    setValues((prev) => ({ ...prev, [id]: value }));
    if (errors[id]) setErrors((prev) => ({ ...prev, [id]: '' }));
    if (serverError) setServerError(null);
  }

  async function handleCopyWebhookUrl() {
    try {
      await navigator.clipboard.writeText(webhookEndpoint ?? webhookEndpointUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback if clipboard API is constrained
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    }
  }

  async function submit() {
    if (submitting || phase !== 'form') return;

    // Validate field formats
    const nextErrors: Record<string, string> = {};
    if (!isProviderOAuth) {
      fields.forEach((f) => {
        nextErrors[f.id] = imValidate(t, f.id, values[f.id] ?? '');
      });
    }
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setServerError(null);
    setOauthFallbackUrl(null);
    setSubmitting(true);
    setPhase('testing');

    const ac = new AbortController();
    abortControllerRef.current = ac;

    let pendingXIntegrationId: string | undefined;
    let pendingXSessionToken: string | undefined;
    const rollbackPendingXIntegration = async () => {
      if (!pendingXIntegrationId || !pendingXSessionToken) return;
      const id = pendingXIntegrationId;
      pendingXIntegrationId = undefined;
      try {
        await fetch(`/api/integrations?id=${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${pendingXSessionToken}` },
        });
      } catch {
        // Best-effort cleanup; the original connection error remains primary.
      }
    };

    try {
      if (isProviderOAuth) {
        const sessionToken = await getAuthToken();
        // Reuse the tenant's existing provider integration: the database intentionally
        // permits one account without an external account ID per provider/tenant.
        const listResponse = await fetch('/api/integrations', {
          method: 'GET',
          headers: { authorization: `Bearer ${sessionToken}` },
          signal: ac.signal,
        });
        const listData = await listResponse.json().catch(() => null);
        if (!listResponse.ok || !Array.isArray(listData?.integrations)) {
          setPhase('form');
          setServerError(listData?.error?.message || im.errServerGeneric.replace('{status}', String(listResponse.status)).replace('{message}', `${oauthProvider} integration could not be checked`));
          return;
        }
        let existing = listData.integrations.find((item: { provider?: string; id?: string; external_account_id?: string | null; config?: Record<string, unknown> }) => item.provider === oauthProvider && typeof item.id === 'string' && (oauthProvider !== 'facebook' || !item.external_account_id || item.config?.facebook_page_selection_required === true));
        let integrationId: string;
        if (existing) {
          // Preserve the current connection until OAuth succeeds. The callback updates
          // this same tenant-scoped integration with the newly authorized credentials.
          integrationId = String(existing.id);
        } else {
          const createResponse = await fetch('/api/integrations', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
            body: JSON.stringify({
              provider: oauthProvider,
              displayName: platformLabel(t, oauthProvider),
              config: { auth_method: 'oauth' },
            }),
            signal: ac.signal,
          });
          const created = await createResponse.json().catch(() => null);
          if (!createResponse.ok || !created?.integration?.id) {
            // Recover a concurrent first-time create instead of surfacing a duplicate-key error.
            const retryList = await fetch('/api/integrations', {
              method: 'GET',
              headers: { authorization: `Bearer ${sessionToken}` },
              signal: ac.signal,
            });
            const retryData = await retryList.json().catch(() => null);
            existing = Array.isArray(retryData?.integrations)
              ? retryData.integrations.find((item: { provider?: string; id?: string; external_account_id?: string | null; config?: Record<string, unknown> }) => item.provider === oauthProvider && typeof item.id === 'string' && (oauthProvider !== 'facebook' || !item.external_account_id || item.config?.facebook_page_selection_required === true))
              : undefined;
            if (!existing) {
              setPhase('form');
              setServerError(created?.error?.message || im.errServerGeneric.replace('{status}', String(createResponse.status)).replace('{message}', `${oauthProvider} integration could not be created`));
              return;
            }
            integrationId = String(existing.id);
          } else {
            integrationId = String(created.integration.id);
            pendingXIntegrationId = integrationId;
            pendingXSessionToken = sessionToken;
          }
        }
        const startResponse = await fetch(`/api/integrations/oauth/start?integrationId=${encodeURIComponent(integrationId)}&response=json`, {
          method: 'GET',
          headers: { authorization: `Bearer ${sessionToken}` },
          signal: ac.signal,
        });
        const startResponseText = await startResponse.text();
        let startData: unknown = null;
        try { startData = startResponseText ? JSON.parse(startResponseText) : null; } catch { /* Vercel may return a plain-text routing error. */ }
        const startPayload = startData && typeof startData === 'object' ? startData as Record<string, unknown> : {};
        const authorizationUrl = typeof startPayload.authorizationUrl === 'string' ? startPayload.authorizationUrl : null;
        if (!startResponse.ok || !authorizationUrl) {
          await rollbackPendingXIntegration();
          setPhase('form');
          const requestId = startResponse.headers.get('x-vercel-id');
          const nonJsonRoutingError = !startResponse.headers.get('content-type')?.includes('application/json')
            ? `Vercel returned a non-JSON response (HTTP ${startResponse.status}${requestId ? `, request ${requestId}` : ''}).`
            : '';
          const errorPayload = startPayload.error && typeof startPayload.error === 'object' ? startPayload.error as Record<string, unknown> : {};
          const serverMessage = typeof errorPayload.message === 'string' ? errorPayload.message : null;
          setServerError(serverMessage || nonJsonRoutingError || im.errServerGeneric.replace('{status}', String(startResponse.status)).replace('{message}', `${oauthProvider} OAuth could not be started`));
          return;
        }
        pendingXIntegrationId = undefined;
        pendingXSessionToken = undefined;
        // Continue OAuth in the current tab; if the browser blocks navigation, expose a manual fallback.
        setOauthFallbackUrl(authorizationUrl);
        window.location.assign(authorizationUrl);
        window.setTimeout(() => {
          setSubmitting(false);
          setPhase('form');
          setServerError(pt
            ? 'A autorização não abriu automaticamente. Use o link abaixo para continuar.'
            : 'Authorization did not open automatically. Use the link below to continue.');
        }, 8000);
        return;
      } else if (platform === 'webhook') {
        const webhookToken = (values.secretKey ?? '').trim();
        const sessionToken = await getAuthToken();
        const createResponse = await fetch('/api/integrations', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            provider: 'webhook',
            displayName: platformLabel(t, 'webhook'),
            externalAccountId: crypto.randomUUID(),
            secrets: { webhook_secret: webhookToken },
          }),
          signal: ac.signal,
        });
        const created = await createResponse.json().catch(() => null);
        if (!createResponse.ok || !created?.integration?.id) {
          setPhase('form');
          setServerError(created?.error?.message || im.errServerGeneric.replace('{status}', String(createResponse.status)).replace('{message}', 'Unable to create webhook integration'));
          return;
        }

        const integrationId = String(created.integration.id);
        pendingXIntegrationId = integrationId;
        pendingXSessionToken = sessionToken;
        const endpointUrl = `${window.location.origin}/api/webhooks/incoming?integration_id=${encodeURIComponent(integrationId)}`;
        setWebhookEndpoint(endpointUrl);
        const sourceResponse = await fetch('/api/sources', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            platform: 'webhook',
            status: 'operational',
            connected: true,
            displayName: platformLabel(t, 'webhook'),
            configMetadata: { endpointUrl, integrationId },
          }),
          signal: ac.signal,
        });
        if (!sourceResponse.ok) {
          // Roll back the newly created integration and its secret atomically.
          await rollbackPendingXIntegration();
          setPhase('form');
          setServerError(im.errServerGeneric.replace('{status}', String(sourceResponse.status)).replace('{message}', 'Webhook source could not be registered'));
          return;
        }

        pendingXIntegrationId = undefined;
        pendingXSessionToken = undefined;
        setSuccessDetails({
          accepted: 0,
          persistedTo: 'none',
          connector: 'webhook',
          timestamp: new Date().toLocaleTimeString(t.language === 'PT' ? 'pt-BR' : 'en-US'),
        });
        setPhase('success');
        onConnected('webhook', { count: '0', lastSync: t.language === 'PT' ? 'agora' : 'just now', integrationId });
      } else if (platformKey === 'x' || platformKey === 'support') {
        const sessionToken = await getAuthToken();
        const isX = platformKey === 'x';
        const provider = isX ? 'x' : 'zendesk';
        const integrationPayload = isX ? {
          provider,
          displayName: platformLabel(t, 'x'),
          externalAccountId: (values.accountId ?? '').trim(),
          secrets: { bearer_token: (values.bearerToken ?? '').trim() },
        } : {
          provider: 'zendesk',
          displayName: platformLabel(t, 'support'),
          externalAccountId: `${(values.subdomain ?? '').trim()}:${(values.email ?? '').trim().toLowerCase()}`,
          config: {
            subdomain: (values.subdomain ?? '').trim().toLowerCase(),
            email: (values.email ?? '').trim().toLowerCase(),
          },
          secrets: { api_token: (values.apiToken ?? '').trim() },
        };
        const createResponse = await fetch('/api/integrations', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
          body: JSON.stringify(integrationPayload),
          signal: ac.signal,
        });
        const created = await createResponse.json().catch(() => null);
        if (!createResponse.ok || !created?.integration?.id) {
          setPhase('form');
          setServerError(created?.error?.message || im.errServerGeneric.replace('{status}', String(createResponse.status)).replace('{message}', `Unable to create ${provider} integration`));
          return;
        }
        const integrationId = String(created.integration.id);
        pendingXIntegrationId = integrationId;
        pendingXSessionToken = sessionToken;
        const endpoint = isX
          ? `/api/connectors/x?dryRun=true&integrationId=${encodeURIComponent(integrationId)}`
          : `/api/connectors/zendesk?dryRun=true&integrationId=${encodeURIComponent(integrationId)}`;
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${sessionToken}`,
            'x-integration-id': integrationId,
          },
          signal: ac.signal,
        });
        if (response.ok) {
          const data = await response.json();
          const sourceResponse = await fetch('/api/sources', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
            body: JSON.stringify({
              platform: isX ? 'x' : 'support',
              status: 'operational',
              connected: true,
              displayName: platformLabel(t, isX ? 'x' : 'support'),
              configMetadata: { integrationId, verifiedAt: new Date().toISOString() },
            }),
            signal: ac.signal,
          });
          if (!sourceResponse.ok) {
            await rollbackPendingXIntegration();
            setPhase('form');
            setServerError(im.errServerGeneric.replace('{status}', String(sourceResponse.status)).replace('{message}', `${provider} source could not be registered`));
            return;
          }
          pendingXIntegrationId = undefined;
          const accepted = data.sync?.counts?.fetched ?? data.items?.length ?? 0;
          setSuccessDetails({
            accepted,
            persistedTo: data.persistedTo ?? 'none',
            requestId: data.requestId,
            connector: provider,
          });
          setPhase('success');
          onConnected(isX ? 'x' : 'support', {
            count: String(accepted),
            lastSync: t.language === 'PT' ? 'agora' : 'just now',
            integrationId,
          });
        } else {
          await rollbackPendingXIntegration();
          const errData = await response.json().catch(() => null);
          setPhase('form');
          const errMsg = errData?.error?.message || errData?.message || '';
          setServerError(errMsg || im.errServerGeneric.replace('{status}', String(response.status)).replace('{message}', response.statusText || 'Error'));
        }
      } else {
        // External social / app store providers requiring developer portal credentials
        setPhase('form');
        setServerError(im.externalProviderNoticeDesc);
      }
    } catch (err: unknown) {
      await rollbackPendingXIntegration();
      if (ac.signal.aborted) {
        setPhase('form');
        setServerError(im.errNetworkOrAborted);
      } else {
        setPhase('form');
        const msg = err instanceof Error ? err.message : String(err);
        setServerError(im.errServerGeneric.replace('{status}', 'Network').replace('{message}', msg));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isExternalPending = !isProviderOAuth && platformKey !== 'webhook' && platformKey !== 'x' && platformKey !== 'support';

  return createPortal((
    <div
      className="im-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && phase !== 'testing') handleCancel();
      }}
    >
      <div className="im-dialog" role="dialog" aria-modal="true" aria-labelledby="im-connect-title">
        {phase === 'form' && (
          <>
            <div className="im-head">
              <div className="im-head-main">
                <span className={`source-platform-icon ${platform}`}><PlatformIcon size={22} /></span>
                <div>
                  <h2 id="im-connect-title">
                    {(mode === 'configure' ? im.configureTitle : im.connectTitle).replace('{platform}', name)}
                  </h2>
                  <p>{im.connectSubtitle}</p>
                </div>
              </div>
              <button type="button" className="im-icon-btn" aria-label={im.cancel} onClick={handleCancel}>
                <Icon name="x" size={18} />
              </button>
            </div>

            {/* Help / Guidance Box */}
            <p className="im-help"><Icon name="sparkles" size={15} /><span>{im.help[platform]}</span></p>

            {/* Webhook Endpoint Display and Copy Box */}
            {platform === 'webhook' && (
              <div className="im-endpoint-box" style={{ marginBottom: 16 }}>
                <label>{im.endpointLabel}</label>
                <div className="im-endpoint-row">
                  <span className="im-endpoint-code">{webhookEndpoint ?? (t.language === 'PT' ? 'Será gerado após conectar' : 'Generated after connecting')}</span>
                  <button
                    type="button"
                    className="im-copy-btn"
                    onClick={handleCopyWebhookUrl}
                    title={im.copyEndpoint}
                  >
                    <Icon name={copiedUrl ? 'check' : 'copy'} size={14} />
                    <span>{copiedUrl ? im.copiedEndpoint : im.copyEndpoint}</span>
                  </button>
                </div>
                <small style={{ color: '#94a3b8', fontSize: '11.5px', lineHeight: 1.45 }}>
                  {im.webhookNotice}
                </small>
              </div>
            )}

            {isProviderOAuth && (
              <div className="im-alert-notice" style={{ marginBottom: 16 }}>
                <Icon name="lock" size={16} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 2 }}>{isXOAuth ? (pt ? 'Conexão segura com X' : 'Secure connection with X') : t.language === 'PT' ? (isInstagramOAuth || isFacebookOAuth ? 'Conexão segura com a Meta' : 'Conexão segura com Google') : (isInstagramOAuth || isFacebookOAuth ? 'Secure connection with Meta' : 'Secure Google connection')}</strong>
                  <span>{isXOAuth ? (pt ? 'Você será redirecionado ao X para autorizar a leitura do perfil, publicações e menções. Nenhum token manual será solicitado.' : 'You will be redirected to X to authorize profile, posts and mentions reading. No manual token is required.') : t.language === 'PT' ? (isInstagramOAuth ? 'Você será redirecionado à Meta para autorizar sua conta profissional do Instagram. Nenhum token manual será solicitado.' : isFacebookOAuth ? 'Você autorizará sua conta Meta e depois escolherá as Páginas do Facebook que deseja conectar.' : 'Você será redirecionado ao Google para autorizar o acesso ao canal. Nenhuma API key será solicitada.') : (isInstagramOAuth ? 'You will be redirected to Meta to authorize your Instagram professional account. No manual token is required.' : isFacebookOAuth ? 'You will authorize your Meta account and then choose the Facebook Pages you want to connect.' : 'You will be redirected to Google to authorize channel access. No API key is required.')}</span>
                </div>
              </div>
            )}

            {/* External Platform Prerequisite Notice */}
            {isExternalPending && (
              <div className="im-alert-notice" style={{ marginBottom: 16 }}>
                <Icon name="alert" size={16} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 2 }}>{im.externalProviderNoticeTitle}</strong>
                  <span>{im.externalProviderNoticeDesc}</span>
                </div>
              </div>
            )}

            {/* Server Error Alert */}
            {serverError && (
              <div className="im-alert-error" role="alert" style={{ marginBottom: 16 }}>
                <Icon name="x" size={16} />
                <span>
                  {serverError}
                  {oauthFallbackUrl && (
                    <a href={oauthFallbackUrl} style={{ display: 'block', marginTop: 8, color: 'inherit', textDecoration: 'underline' }}>
                      {isXOAuth ? (pt ? 'Abrir autorização do X' : 'Open X authorization') : pt ? 'Abrir autorização da Meta' : 'Open Meta authorization'}
                    </a>
                  )}
                </span>
              </div>
            )}

            <form
              className="im-form"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              {fields.map((field, i) => {
                const def = im.fields[field.id];
                const inputId = `im-${platform}-${field.id}`;
                const error = errors[field.id];
                const isSecret = field.kind === 'secret';
                const show = revealed[field.id];
                return (
                  <div className="im-field" key={field.id}>
                    <label htmlFor={inputId}>{def.label}</label>
                    {field.kind === 'textarea' ? (
                      <textarea
                        id={inputId}
                        ref={i === 0 ? firstField : undefined}
                        className={`im-input mono ${error ? 'invalid' : ''}`}
                        rows={4}
                        value={values[field.id] ?? ''}
                        placeholder={def.placeholder}
                        spellCheck={false}
                        autoCapitalize="none"
                        aria-invalid={Boolean(error)}
                        onChange={(e) => setValue(field.id, e.target.value)}
                      />
                    ) : (
                      <div className={`im-input-wrap ${error ? 'invalid' : ''}`}>
                        <input
                          id={inputId}
                          ref={i === 0 ? firstField : undefined}
                          className="im-input"
                          type={isSecret && !show ? 'password' : 'text'}
                          value={values[field.id] ?? ''}
                          placeholder={def.placeholder}
                          autoComplete="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          aria-invalid={Boolean(error)}
                          onChange={(e) => setValue(field.id, e.target.value)}
                        />
                        {field.suffix && <span className="im-suffix">{field.suffix}</span>}
                        {isSecret && (
                          <button
                            type="button"
                            className="im-eye"
                            aria-label={show ? im.hide : im.show}
                            aria-pressed={Boolean(show)}
                            onClick={() => setRevealed((prev) => ({ ...prev, [field.id]: !prev[field.id] }))}
                          >
                            <Icon name={show ? 'eyeOff' : 'eye'} size={17} />
                          </button>
                        )}
                      </div>
                    )}
                    {error && <small className="im-error">{error}</small>}
                  </div>
                );
              })}

              <p className="im-secure"><Icon name="lock" size={14} /> {im.secureNote}</p>

              <div className="im-actions">
                <button type="button" className="im-btn ghost" onClick={handleCancel}>
                  {im.cancel}
                </button>
                <button type="submit" className="im-btn primary" disabled={submitting}>
                  <Icon name="plugZap" size={16} />
                  {isProviderOAuth
                    ? (isXOAuth ? (t.language === 'PT' ? 'Conectar com X' : 'Connect with X') : isInstagramOAuth || isFacebookOAuth ? (t.language === 'PT' ? 'Conectar com Meta' : 'Connect with Meta') : (t.language === 'PT' ? 'Conectar com Google' : 'Connect with Google'))
                    : platform === 'webhook'
                    ? im.testEventText
                    : mode === 'configure'
                    ? im.save
                    : im.connect}
                </button>
              </div>
            </form>
          </>
        )}

        {phase === 'testing' && (
          <div className="im-state" role="status" aria-live="polite">
            <span className="im-spinner" aria-hidden="true" />
            <h2>{platform === 'webhook' ? im.testingWebhook : im.testing}</h2>
            <p>{im.testingSub.replace('{platform}', name)}</p>
            <div style={{ marginTop: 20 }}>
              <button
                type="button"
                className="im-btn ghost"
                onClick={handleCancel}
              >
                {im.cancel}
              </button>
            </div>
          </div>
        )}

        {phase === 'success' && (
          <div className="im-state success" role="status" aria-live="polite">
            <span className="im-success-icon"><Icon name="check" size={30} /></span>
            <h2>{im.successTitle}</h2>
            <p>{platform === 'webhook' ? im.successWebhook : im.successText.replace('{platform}', name)}</p>
            {platform === 'webhook' && webhookEndpoint && (
              <div className="im-endpoint-box" style={{ margin: '16px 0', textAlign: 'left' }}>
                <label>{im.endpointLabel}</label>
                <div className="im-endpoint-row">
                  <span className="im-endpoint-code">{webhookEndpoint}</span>
                  <button type="button" className="im-copy-btn" onClick={handleCopyWebhookUrl} title={im.copyEndpoint}>
                    <Icon name={copiedUrl ? 'check' : 'copy'} size={14} />
                    <span>{copiedUrl ? im.copiedEndpoint : im.copyEndpoint}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Real Server Response Metadata */}
            {successDetails && (
              <div className="im-server-meta">
                {successDetails.accepted !== undefined && (
                  <div className="im-server-meta-row">
                    <span>{im.serverEventsAccepted}</span>
                    <strong>{successDetails.accepted}</strong>
                  </div>
                )}
                <div className="im-server-meta-row">
                  <span>{im.serverPersisted}</span>
                  <strong>
                    {successDetails.persistedTo === 'supabase'
                      ? im.serverPersistedDb
                      : im.serverPersistedNone}
                  </strong>
                </div>
                {successDetails.requestId && (
                  <div className="im-server-meta-row">
                    <span>{im.serverRequestId}</span>
                    <span>{successDetails.requestId}</span>
                  </div>
                )}
              </div>
            )}

            <button type="button" className="im-btn primary full" onClick={onClose}>
              {im.done}
            </button>
          </div>
        )}
      </div>
    </div>
  ), document.body);
}