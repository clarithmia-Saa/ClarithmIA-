import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Translation } from '@/i18n';
import { Icon } from '@/components/icons';
import { ConnectSourceModal, IntegrationAccountsModal, SourcePickerModal } from '@/components/IntegrationModals';
import {
  PLATFORM_ICONS,
  platformDesc,
  platformLabel,
  statusLabel,
  type PlatformId,
  type StatusId,
} from '@/components/platforms';
import { getAuthToken } from '@/lib/supabase';

type SourceRow = {
  platform: PlatformId;
  status: StatusId;
  count: string;
  lastSync: string;
  connected: boolean;
  integrationId?: string;
  integrationCount?: number;
};

type ConnectTarget = { platform: PlatformId; mode: 'connect' | 'configure'; index: number | null };

function formatLastSync(iso: string | null, t: Translation): string {
  if (!iso) return '—';
  try {
    const diffMs = Date.now() - new Date(iso).getTime();
    if (diffMs < 60_000) return t.language === 'PT' ? 'agora' : 'just now';
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return t.language === 'PT' ? `há ${mins} min` : `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t.language === 'PT' ? `há ${hours}h` : `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return t.language === 'PT' ? `há ${days}d` : `${days}d ago`;
  } catch {
    return '—';
  }
}

interface RawSourceItem {
  platform: PlatformId;
  status: StatusId;
  feedbacksCount?: number;
  lastSyncAt?: string | null;
  connected?: boolean;
  configMetadata?: Record<string, unknown>;
  integrationId?: string;
  integrationCount?: number;
}

function SourcesView({ t }: { t: Translation }) {
  // Sources are loaded from the authenticated API; translation dictionaries contain labels only.
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState<PlatformId | null>(null);
  const [persistedTarget, setPersistedTarget] = useState<'supabase' | 'none' | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [target, setTarget] = useState<ConnectTarget | null>(null);
  const [accountsPlatform, setAccountsPlatform] = useState<PlatformId | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const fetchSources = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setLoading(true);
    setLoadError(null);

    try {
      const token = await getAuthToken();
      const response = await fetch('/api/sources', {
        method: 'GET',
        headers: {
          authorization: `Bearer ${token}`,
        },
        signal: ac.signal,
      });

      const data = await response.json().catch(() => null) as {
        sources?: RawSourceItem[];
        persistedTo?: 'supabase' | 'none';
        error?: { code?: string; message?: string; requestId?: string };
      } | null;
      if (!response.ok) {
        const code = data?.error?.code ?? `HTTP_${response.status}`;
        const requestId = data?.error?.requestId ?? response.headers.get('x-request-id');
        const detail = [code, requestId ? `ID: ${requestId}` : null].filter(Boolean).join(' · ');
        throw new Error(detail || response.statusText);
      }
      if (data && Array.isArray(data.sources)) {
        const rows: SourceRow[] = (data.sources as RawSourceItem[]).map((item: RawSourceItem) => ({
          platform: item.platform,
          status: item.status,
          count: item.feedbacksCount ? Number(item.feedbacksCount).toLocaleString(t.language === 'PT' ? 'pt-BR' : 'en-US') : '0',
          lastSync: formatLastSync(item.lastSyncAt ?? null, t),
          connected: Boolean(item.connected),
          ...(typeof item.integrationId === 'string' ? { integrationId: item.integrationId } : {}),
          ...(typeof item.integrationCount === 'number' ? { integrationCount: item.integrationCount } : {}),
        }));
        setSources(rows);
        setPersistedTarget(data.persistedTo ?? 'none');
      }
    } catch (error) {
      if (!ac.signal.aborted) {
        const detail = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
        console.error('[ClarithmIA Sources] Failed to load sources:', detail);
        setLoadError(`${t.sources.errorLoading} (${detail})`);
      }
    } finally {
      if (!ac.signal.aborted) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    fetchSources();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchSources]);
  useEffect(() => {
    const resultUrl = new URL(window.location.href);
    const oauthStatus = resultUrl.searchParams.get('connect_oauth');
    const provider = resultUrl.searchParams.get('provider');
    if ((oauthStatus !== 'success' && oauthStatus !== 'error') || !provider) return;
    const knownProvider = ['youtube', 'instagram', 'facebook', 'tiktok', 'linkedin', 'x', 'zendesk', 'appstore', 'playstore'].includes(provider);
    if (!knownProvider) return;
    setFeedbackNotice(oauthStatus === 'success'
      ? (t.language === 'PT' ? 'Conta conectada com sucesso. As fontes foram atualizadas.' : 'Account connected successfully. Sources have been refreshed.')
      : (t.language === 'PT' ? 'A autorização não foi concluída. Verifique as permissões e tente novamente.' : 'Authorization was not completed. Check permissions and try again.'));
    resultUrl.searchParams.delete('connect_oauth');
    resultUrl.searchParams.delete('provider');
    window.history.replaceState({}, '', resultUrl.pathname + resultUrl.search + resultUrl.hash);
    if (oauthStatus === 'success') void fetchSources();
  }, [fetchSources, t.language]);

  const connectedCount = useMemo(() => sources.filter((s) => s.connected).length, [sources]);

  const connectedPlatforms = useMemo(() => {
    const set = new Set<PlatformId>();
    sources.forEach((s) => {
      if (s.connected) set.add(s.platform);
    });
    return set;
  }, [sources]);

  async function disconnect(platform: PlatformId) {
    if (disconnecting) return;
    setDisconnecting(platform);
    setFeedbackNotice(null);

    try {
      const token = await getAuthToken();
      const source = sources.find((item) => item.platform === platform);
      if ((source?.integrationCount ?? 0) > 1) {
        throw new Error('Multiple accounts are connected for this provider; disconnect must target an individual account.');
      }

      if (source?.integrationId) {
        const response = await fetch(`/api/integrations?id=${encodeURIComponent(source.integrationId)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}: integration disconnect failed`);

        // The backend transaction also updates the provider-level source row
        // when this was the last active account. Re-read authoritative state
        // rather than issuing a second, non-atomic PATCH request.
        await fetchSources();
        setFeedbackNotice(t.sources.disconnectSuccess);
        window.setTimeout(() => setFeedbackNotice(null), 5000);
        return;
      }

      // Legacy source-only connections have no integration registry entry.
      const response = await fetch('/api/sources', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ platform, action: 'disconnect' }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      // Update local state: feedback is preserved in the database
      setSources((prev) =>
        prev.map((s) => (s.platform === platform ? { ...s, connected: false, status: 'disconnected', lastSync: '—' } : s)),
      );
      setFeedbackNotice(t.sources.disconnectSuccess);
      window.setTimeout(() => setFeedbackNotice(null), 5000);
    } catch {
      setFeedbackNotice(t.sources.disconnectError);
      window.setTimeout(() => setFeedbackNotice(null), 5000);
    } finally {
      setDisconnecting(null);
    }
  }

  function markConnected(platform: PlatformId, index: number | null, meta?: { count?: string; lastSync?: string; integrationId?: string }) {
    setSources((prev) => {
      const existing = index !== null ? index : prev.findIndex((s) => s.platform === platform);
      const nextSync = meta?.lastSync ?? (t.language === 'PT' ? 'agora' : 'just now');
      const nextCount = meta?.count ?? '1';
      if (existing >= 0 && prev[existing]) {
        return prev.map((s, i) =>
          i === existing
            ? {
                ...s,
                connected: true,
                status: 'operational',
                lastSync: nextSync,
                count: s.count === '0' ? nextCount : s.count,
                ...(meta?.integrationId ? { integrationId: meta.integrationId, integrationCount: (s.integrationCount ?? 0) + 1 } : {}),
              }
            : s,
        );
      }
      return [...prev, { platform, status: 'operational', count: nextCount, lastSync: nextSync, connected: true, ...(meta?.integrationId ? { integrationId: meta.integrationId, integrationCount: 1 } : {}) }];
    });
  }

  const [activeTab, setActiveTab] = useState<'connected' | 'discover' | 'activity' | 'settings'>('connected');
  const [searchTerm, setSearchTerm] = useState('');
  const isPt = t.language === 'PT';
  const tabLabels = isPt
    ? { connected: 'Conectadas', discover: 'Descobrir', activity: 'Atividade', settings: 'Configurações' }
    : { connected: 'Connected', discover: 'Discover', activity: 'Activity', settings: 'Settings' };
  const connectedSources = sources.filter((item) => item.connected);
  const catalogPlatforms = t.sources.availableSources as readonly PlatformId[];
  const filteredPlatforms = catalogPlatforms.filter((platform) => {
    const label = platformLabel(t, platform).toLowerCase();
    const description = platformDesc(t, platform).toLowerCase();
    return label.includes(searchTerm.toLowerCase()) || description.includes(searchTerm.toLowerCase());
  });
  const filteredConnected = connectedSources.filter((item) => {
    return platformLabel(t, item.platform).toLowerCase().includes(searchTerm.toLowerCase());
  });
  const syncingCount = connectedSources.filter((item) => item.status === 'syncing').length;
  const errorCount = connectedSources.filter((item) => item.status === 'error').length;

  return (
    <div className="sources-view integrations-view">
      <header className="integrations-heading">
        <div>
          <p className="panel-kicker"><Icon name="workflow" size={13} /> CLARITHMIA CONNECT</p>
          <h1 className="sources-title">{isPt ? 'Integrações' : 'Integrations'}</h1>
          <p className="sources-subtitle">{isPt
            ? 'Todas as vozes dos seus clientes, conectadas em um só lugar.'
            : 'Every customer voice, connected in one place.'}</p>
        </div>
        {persistedTarget === 'supabase' && (
          <span className="integrations-storage"><Icon name="check-circle" size={13} /> {t.sources.storageStatusSupabase}</span>
        )}
      </header>

      <section className="integration-hero" aria-label={isPt ? 'Conectar integração' : 'Connect integration'}>
        <button type="button" className="integration-hero-pill" onClick={() => setPickerOpen(true)}>
          <span className="integration-hero-label">{isPt ? 'Conecte sua integração' : 'Connect your integration'}</span>
          <span className="integration-hero-providers" aria-hidden="true">
            <span className="integration-provider-mark youtube"><Icon name="youtube" size={17} /></span>
            <span className="integration-provider-mark zendesk"><Icon name="headset" size={17} /></span>
            <span className="integration-provider-mark appstore"><Icon name="app-window" size={16} /></span>
          </span>
          <span className="integration-hero-access"><Icon name="arrow-up-right" size={17} /></span>
        </button>
        <p className="integration-hero-caption">{isPt
          ? 'Conecte seus canais para reunir feedbacks e transformar cada sinal em inteligência útil.'
          : 'Connect your channels to bring feedback together and turn every signal into useful intelligence.'}</p>
      </section>

      {feedbackNotice && (
        <div className="integration-notice" role="status">
          <Icon name="check-circle" size={16} /><span>{feedbackNotice}</span>
          <button type="button" aria-label={isPt ? 'Fechar aviso' : 'Dismiss notice'} onClick={() => setFeedbackNotice(null)}><Icon name="x" size={14} /></button>
        </div>
      )}
      {loadError && (
        <div className="integration-error" role="alert">
          <Icon name="alert-circle" size={16} /><span>{loadError}</span>
          <button type="button" className="source-action configure" onClick={fetchSources}><Icon name="refresh-cw" size={13} /> {t.sources.retry}</button>
        </div>
      )}

      <nav className="integration-tabs" aria-label={isPt ? 'Seções de integrações' : 'Integration sections'}>
        {(['connected', 'discover', 'activity', 'settings'] as const).map((tab) => (
          <button key={tab} type="button" className={`integration-tab ${activeTab === tab ? 'active' : ''}`} aria-current={activeTab === tab ? 'page' : undefined} onClick={() => { setActiveTab(tab); setSearchTerm(''); }}>
            {tab === 'connected' && <Icon name="plug" size={15} />}
            {tab === 'discover' && <Icon name="compass" size={15} />}
            {tab === 'activity' && <Icon name="activity" size={15} />}
            {tab === 'settings' && <Icon name="settings-2" size={15} />}
            {tabLabels[tab]}
            {tab === 'connected' && <span className="integration-tab-count">{connectedCount}</span>}
          </button>
        ))}
      </nav>

      <section className="integration-overview" aria-label={isPt ? 'Resumo das integrações' : 'Integration overview'}>
        <div className="integration-overview-card">
          <span className="integration-overview-icon"><Icon name="plug" size={16} /></span>
          <div><strong>{loading ? '—' : connectedCount.toString().padStart(2, '0')}</strong><span>{isPt ? 'Conexões ativas' : 'Active connections'}</span></div>
        </div>
        <div className="integration-overview-card">
          <span className="integration-overview-icon"><Icon name="refresh-cw" size={16} /></span>
          <div><strong>{loading ? '—' : syncingCount.toString().padStart(2, '0')}</strong><span>{isPt ? 'Sincronizando' : 'Syncing now'}</span></div>
        </div>
        <div className="integration-overview-card">
          <span className="integration-overview-icon"><Icon name="alert-circle" size={16} /></span>
          <div><strong>{loading ? '—' : errorCount.toString().padStart(2, '0')}</strong><span>{isPt ? 'Precisam de atenção' : 'Need attention'}</span></div>
        </div>
      </section>

      {(activeTab === 'connected' || activeTab === 'discover') && (
        <div className="integration-section-toolbar">
          <div>
            <h2>{activeTab === 'connected' ? (isPt ? 'Suas conexões' : 'Your connections') : (isPt ? 'Explore integrações' : 'Explore integrations')}</h2>
            <p>{activeTab === 'connected'
              ? (isPt ? 'Gerencie contas conectadas e acompanhe a coleta de feedback.' : 'Manage connected accounts and monitor feedback collection.')
              : (isPt ? 'Escolha os canais que trazem feedback legítimo para sua operação.' : 'Choose the channels that bring meaningful feedback into your workspace.')}</p>
          </div>
          <label className="integration-search">
            <Icon name="search" size={15} />
            <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder={isPt ? 'Buscar integração' : 'Search integrations'} />
          </label>
        </div>
      )}

      {activeTab === 'connected' && (
        loading ? (
          <div className="integration-card-grid" aria-busy="true" aria-label={t.sources.loadingSources}>
            {Array.from({ length: 3 }).map((_, index) => <div className="integration-skeleton" key={index} />)}
          </div>
        ) : filteredConnected.length ? (
          <div className="integration-card-grid">
            {filteredConnected.map((source, index) => {
              const PlatformIcon = PLATFORM_ICONS[source.platform];
              const isDisconnectingThis = disconnecting === source.platform;
              return (
                <article className="integration-card is-connected" key={`${source.platform}-${index}`}>
                  <div className="integration-card-top">
                    <span className={`integration-platform-icon ${source.platform}`}><PlatformIcon size={23} /></span>
                    <span className={`integration-status ${source.status}`}>
                      <span className="integration-status-dot" />{statusLabel(t, source.status)}
                    </span>
                  </div>
                  <h3>{platformLabel(t, source.platform)}</h3>
                  <p className="integration-card-description">{platformDesc(t, source.platform)}</p>
                  <div className="integration-card-metrics">
                    <div><strong>{source.count}</strong><span>{t.sources.feedbacksCaptured}</span></div>
                    <div><strong>{source.lastSync}</strong><span>{t.sources.lastSync}</span></div>
                  </div>
                  <div className="integration-card-actions">
                    {(source.integrationCount ?? 0) > 0 ? (
                      <button className="integration-action primary" type="button" onClick={() => setAccountsPlatform(source.platform)}><Icon name="users" size={14} /> {isPt ? 'Gerenciar contas' : 'Manage accounts'} ({source.integrationCount})</button>
                    ) : (
                      <>
                        <button className="integration-action primary" type="button" onClick={() => setTarget({ platform: source.platform, mode: 'configure', index })}><Icon name="settings" size={14} /> {t.sources.configure}</button>
                        <button className="integration-action quiet" type="button" disabled={isDisconnectingThis} onClick={() => disconnect(source.platform)}>{isDisconnectingThis ? <Icon name="loader-circle" className="spin" size={14} /> : <Icon name="unplug" size={14} />} {isDisconnectingThis ? t.sources.disconnecting : t.sources.disconnect}</button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="integration-empty">
            <span><Icon name="plug" size={22} /></span>
            <h3>{isPt ? 'Suas conexões começam aqui' : 'Your connections start here'}</h3>
            <p>{isPt ? 'Conecte seu primeiro canal para reunir feedbacks em um só lugar.' : 'Connect your first channel to bring feedback together in one place.'}</p>
            <button type="button" className="integration-empty-action" onClick={() => setPickerOpen(true)}>{isPt ? 'Conectar integração' : 'Connect integration'} <Icon name="arrow-up-right" size={15} /></button>
          </div>
        )
      )}

      {activeTab === 'discover' && (
        <div className="integration-card-grid">
          {filteredPlatforms.map((platform) => {
            const PlatformIcon = PLATFORM_ICONS[platform];
            const connected = connectedPlatforms.has(platform);
            const source = sources.find((item) => item.platform === platform);
            return (
              <article className={`integration-card discover-card ${connected ? 'is-connected' : ''}`} key={platform}>
                <div className="integration-card-top">
                  <span className={`integration-platform-icon ${platform}`}><PlatformIcon size={23} /></span>
                  <span className={`integration-discover-label ${connected ? 'connected' : ''}`}>{connected ? (isPt ? 'Conectada' : 'Connected') : (isPt ? 'Disponível' : 'Available')}</span>
                </div>
                <h3>{platformLabel(t, platform)}</h3>
                <p className="integration-card-description">{platformDesc(t, platform)}</p>
                <div className="integration-discover-footer">
                  {connected && (source?.integrationCount ?? 0) > 0
                    ? <button className="integration-action primary" type="button" onClick={() => setAccountsPlatform(platform)}><Icon name="users" size={14} /> {isPt ? 'Gerenciar contas' : 'Manage accounts'}</button>
                    : <button className="integration-action primary" type="button" onClick={() => { const index = sources.findIndex((item) => item.platform === platform); setTarget({ platform, mode: connected ? 'configure' : 'connect', index: index >= 0 ? index : null }); }}><Icon name={connected ? 'settings' : 'plus'} size={14} /> {connected ? t.sources.configure : t.sources.connect}</button>}
                </div>
              </article>
            );
          })}
          {!filteredPlatforms.length && <div className="integration-empty compact"><p>{isPt ? 'Nenhuma integração corresponde à busca.' : 'No integrations match your search.'}</p></div>}
        </div>
      )}

      {activeTab === 'activity' && (
        <section className="integration-activity-panel">
          <div className="integration-section-toolbar">
            <div><h2>{isPt ? 'Atividade recente' : 'Recent activity'}</h2><p>{isPt ? 'Último estado de sincronização informado por cada conexão.' : 'Latest sync status reported by each connection.'}</p></div>
            <button type="button" className="integration-action primary" onClick={fetchSources}><Icon name="refresh-cw" size={14} /> {isPt ? 'Atualizar' : 'Refresh'}</button>
          </div>
          {loading ? <p className="integration-muted">{isPt ? 'Carregando atividade…' : 'Loading activity…'}</p> : connectedSources.length ? (
            <div className="integration-activity-list">
              {connectedSources.map((source, index) => {
                const PlatformIcon = PLATFORM_ICONS[source.platform];
                return <div className="integration-activity-row" key={`${source.platform}-activity-${index}`}>
                  <span className={`integration-platform-icon small ${source.platform}`}><PlatformIcon size={18} /></span>
                  <div className="integration-activity-copy"><strong>{platformLabel(t, source.platform)}</strong><span>{isPt ? 'Última sincronização' : 'Last sync'} · {source.lastSync}</span></div>
                  <span className={`integration-status ${source.status}`}><span className="integration-status-dot" />{statusLabel(t, source.status)}</span>
                </div>;
              })}
            </div>
          ) : <div className="integration-empty compact"><p>{isPt ? 'Ainda não há atividade. Conecte uma integração para começar.' : 'No activity yet. Connect an integration to get started.'}</p></div>}
        </section>
      )}

      {activeTab === 'settings' && (
        <section className="integration-settings-panel">
          <div className="integration-settings-intro"><span><Icon name="shield-check" size={20} /></span><div><h2>{isPt ? 'Configurações de conexão' : 'Connection settings'}</h2><p>{isPt ? 'A infraestrutura compartilhada protege as credenciais e mantém os dados separados por workspace.' : 'Shared infrastructure protects credentials and keeps data isolated by workspace.'}</p></div></div>
          <div className="integration-setting-row"><div><strong>{isPt ? 'Armazenamento de conexões' : 'Connection storage'}</strong><span>{isPt ? 'Credenciais protegidas no servidor' : 'Credentials protected server-side'}</span></div><span className={`integration-setting-value ${persistedTarget === 'supabase' ? 'ok' : ''}`}>{persistedTarget === 'supabase' ? t.sources.storageStatusSupabase : (persistedTarget === 'none' ? t.sources.storageStatusLocal : '—')}</span></div>
          <div className="integration-setting-row"><div><strong>{isPt ? 'Isolamento por workspace' : 'Workspace isolation'}</strong><span>{isPt ? 'Cada conexão pertence à organização autenticada.' : 'Each connection belongs to the authenticated organization.'}</span></div><span className="integration-setting-value ok"><Icon name="check-circle" size={14} /> {isPt ? 'Ativo' : 'Active'}</span></div>
          <p className="integration-settings-note">{isPt ? 'Tokens e segredos não são exibidos nesta área. Gerencie autorizações individualmente em cada integração.' : 'Tokens and secrets are never displayed here. Manage authorizations individually within each integration.'}</p>
        </section>
      )}

      {pickerOpen && (
        <SourcePickerModal t={t} connected={connectedPlatforms} onClose={() => setPickerOpen(false)} onSelect={(platform) => { setPickerOpen(false); setTarget({ platform, mode: 'connect', index: null }); }} />
      )}
      {accountsPlatform && (
        <IntegrationAccountsModal t={t} platform={accountsPlatform} onClose={() => setAccountsPlatform(null)} onChanged={fetchSources} onAdd={() => { if (!accountsPlatform) return; setTarget({ platform: accountsPlatform, mode: 'connect', index: null }); setAccountsPlatform(null); }} />
      )}
      {target && (
        <ConnectSourceModal key={`${target.platform}-${target.mode}-${target.index}`} t={t} platform={target.platform} mode={target.mode} onClose={() => setTarget(null)} onConnected={(platform, meta) => markConnected(platform, target.index, meta)} />
      )}
    </div>
  );

}

export default SourcesView;
