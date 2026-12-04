import { useEffect, useMemo, useRef, useState } from 'react';
import '@/dashboard-analytics.css';
import { AlertCircle, CheckCircle2, Clock3, Database, MessageSquare, RefreshCw, ShieldAlert, Smile, TrendingUp } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import CollectiveTopics from '@/components/CollectiveTopics';

type DashboardAnalyticsData = {
  period: { from: string; to: string; timezone: string };
  kpis: { total_feedback: number; positive_percent: number | null; high_urgency_count: number; critical_count: number };
  sentiment: { positive: number; neutral: number; negative: number };
  series: Array<{ date: string; total: number; positive: number; neutral: number; negative: number }>;
  collective_topics?: { minimum_feedback: number; total_patterns: number; items: Array<{ key: string; label: string; feedback_count: number; active_days: number; first_seen: string; last_seen: string; sentiment: { positive: number; neutral: number; negative: number }; evidence: Array<{ feedback_id: number; created_at: string; excerpt: string }> }> };
  integrations: {
    total: number; connected: number; error: number; pending: number;
    items: Array<{ id: string; provider: string; display_name: string; status: string; last_sync_at: string | null; latest_sync_status: string | null; latest_sync_finished_at: string | null; latest_records_persisted: number; latest_sync_error_code: string | null }>;
  };
};

type Props = { language: 'en' | 'pt'; onNavigate: (tab: string) => void };

const number = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(value);
const dateLabel = (value: string, locale: string) => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'));

export default function DashboardAnalytics({ language, onNavigate }: Props) {
  const pt = language === 'pt';
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('7d');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const rangeMenuRef = useRef<HTMLDivElement>(null);
  const rangeOptions = [
    { value: '7d' as const, label: pt ? 'Últimos 7 dias' : 'Last 7 days' },
    { value: '30d' as const, label: pt ? 'Últimos 30 dias' : 'Last 30 days' },
    { value: '90d' as const, label: pt ? 'Últimos 90 dias' : 'Last 90 days' },
  ];
  const selectedRangeLabel = rangeOptions.find((option) => option.value === range)?.label ?? rangeOptions[0].label;

  useEffect(() => {
    if (!rangeMenuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rangeMenuRef.current?.contains(event.target)) setRangeMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRangeMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [rangeMenuOpen]);
  const [data, setData] = useState<DashboardAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    async function load() {
      setLoading(true);
      setError(null);
      setData(null);
      try {
        if (!isSupabaseConfigured()) throw new Error(pt ? 'O Supabase não está configurado neste ambiente.' : 'Supabase is not configured in this environment.');
        const { data: sessionResult, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionResult.session?.access_token) throw new Error(pt ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
        const session = sessionResult.session;
        const { data: membership, error: membershipError } = await supabase
          .from('organization_members')
          .select('organization_id')
          .eq('user_id', session.user.id)
          .maybeSingle();
        if (membershipError || !membership?.organization_id) throw new Error(pt ? 'Não foi possível identificar sua organização.' : 'Could not identify your organization.');

        const today = new Date();
        const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1));
        const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
        const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
        const params = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() });
        const response = await fetch('/api/dashboard?' + params.toString(), {
          method: 'GET',
          headers: {
            authorization: 'Bearer ' + session.access_token,
            'x-organization-id': membership.organization_id,
            accept: 'application/json',
          },
          cache: 'no-store',
          signal: controller.signal,
        });
        const payload = await response.json() as { ok?: boolean; analytics?: DashboardAnalyticsData; error?: { message?: string } };
        if (!response.ok || !payload.analytics) throw new Error(payload.error?.message || (pt ? 'Não foi possível carregar os indicadores.' : 'Could not load dashboard analytics.'));
        if (current) setData(payload.analytics);
      } catch (cause) {
        if (cause instanceof Error && cause.name === 'AbortError') return;
        if (current) setError(cause instanceof Error ? cause.message : (pt ? 'Falha inesperada ao carregar o Dashboard.' : 'Unexpected error while loading the Dashboard.'));
      } finally {
        if (current) setLoading(false);
      }
    }
    void load();
    return () => { current = false; controller.abort(); };
  }, [range, reload, pt]);

  const total = data?.kpis.total_feedback ?? 0;
  const sentimentTotal = data ? data.sentiment.positive + data.sentiment.neutral + data.sentiment.negative : 0;
  const chartSeries = useMemo(() => {
    const daily = data?.series ?? [];
    if (range !== '90d') return daily;

    // Keep the 90-day history readable by aggregating complete UTC weeks.
    const weeks = new Map<string, { date: string; total: number; positive: number; neutral: number; negative: number }>();
    for (const item of daily) {
      const day = new Date(item.date + 'T00:00:00Z');
      const weekday = (day.getUTCDay() + 6) % 7;
      day.setUTCDate(day.getUTCDate() - weekday);
      const key = day.toISOString().slice(0, 10);
      const bucket = weeks.get(key) ?? { date: key, total: 0, positive: 0, neutral: 0, negative: 0 };
      bucket.total += item.total;
      bucket.positive += item.positive;
      bucket.neutral += item.neutral;
      bucket.negative += item.negative;
      weeks.set(key, bucket);
    }
    return Array.from(weeks.values());
  }, [data, range]);
  const maxDaily = useMemo(() => Math.max(1, ...chartSeries.map((item) => item.total)), [chartSeries]);
  const locale = pt ? 'pt-BR' : 'en-US';

  const labels = pt
    ? { title: 'Visão geral', subtitle: 'Resumo operacional e sinais de experiência do cliente.', period: 'Período', total: 'Feedbacks recebidos', positive: 'Sentimento positivo', urgent: 'Alta urgência', critical: 'Críticos', overview: 'Distribuição de sentimento', trend: 'Volume ao longo do tempo', integrations: 'Saúde das integrações', connected: 'Conectadas', errors: 'Com erro', pending: 'Pendentes', empty: 'Ainda não há feedbacks neste período.', noIntegrations: 'Nenhuma integração cadastrada.', loading: 'Carregando indicadores...', retry: 'Tentar novamente', sources: 'Gerenciar fontes', timezone: 'Os dias são agrupados em UTC.', noPositive: 'Sem dados para calcular', lastSync: 'Última sincronização', records: 'registros persistidos' }
    : { title: 'Overview', subtitle: 'Operational summary and customer experience signals.', period: 'Period', total: 'Feedback received', positive: 'Positive sentiment', urgent: 'High urgency', critical: 'Critical', overview: 'Sentiment distribution', trend: 'Feedback volume over time', integrations: 'Integration health', connected: 'Connected', errors: 'With errors', pending: 'Pending', empty: 'There is no feedback in this period yet.', noIntegrations: 'No integrations configured.', loading: 'Loading analytics...', retry: 'Try again', sources: 'Manage sources', timezone: 'Days are grouped in UTC.', noPositive: 'Not enough data to calculate', lastSync: 'Last sync', records: 'records persisted' };

  const cards = [
    { label: labels.total, value: loading ? '—' : number(total), icon: MessageSquare, tone: 'cyan' },
    { label: labels.positive, value: loading || !data || data.kpis.positive_percent === null ? '—' : data.kpis.positive_percent.toFixed(1) + '%', icon: Smile, tone: 'green', note: data && total === 0 ? labels.noPositive : undefined },
    { label: labels.urgent, value: loading ? '—' : number(data?.kpis.high_urgency_count ?? 0), icon: AlertCircle, tone: 'gold' },
    { label: labels.critical, value: loading ? '—' : number(data?.kpis.critical_count ?? 0), icon: ShieldAlert, tone: 'red' },
  ];

  return (
    <div className="dashboard-content dash-analytics">
      <div className="dash-analytics-heading">
        <div>
          <span className="panel-kicker">{pt ? 'CLARITHMIA · DASHBOARD' : 'CLARITHMIA · DASHBOARD'}</span>
          <h1>{labels.title}</h1>
          <p>{labels.subtitle}</p>
        </div>
        <div className="dash-analytics-actions">
          <label>{labels.period}</label>
          <div className="dash-filter-select" ref={rangeMenuRef}>
            <button
              type="button"
              className="dash-filter-trigger"
              aria-label={labels.period}
              aria-haspopup="listbox"
              aria-expanded={rangeMenuOpen}
              onClick={() => setRangeMenuOpen((open) => !open)}
            >
              <span>{selectedRangeLabel}</span>
              <span className={'dash-filter-chevron' + (rangeMenuOpen ? ' open' : '')} aria-hidden="true" />
            </button>
            {rangeMenuOpen && (
              <div className="dash-filter-menu" role="listbox" aria-label={labels.period}>
                {rangeOptions.map((option) => (
                  <button
                    type="button"
                    key={option.value}
                    role="option"
                    aria-selected={range === option.value}
                    className={'dash-filter-option' + (range === option.value ? ' selected' : '')}
                    onClick={() => {
                      setRange(option.value);
                      setRangeMenuOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    <span className="dash-filter-check" aria-hidden="true">{range === option.value ? '✓' : ''}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="dash-refresh" onClick={() => setReload((value) => value + 1)} disabled={loading} aria-label={pt ? 'Atualizar' : 'Refresh'}>
            <RefreshCw size={15} className={loading ? 'dash-spinning' : ''} />
          </button>
        </div>
      </div>

      {error && <div className="dash-state dash-state-error" role="alert"><AlertCircle size={18} /><span>{error}</span><button onClick={() => setReload((value) => value + 1)}>{labels.retry}</button></div>}

      <div className="dash-kpi-grid">
        {cards.map(({ label, value, icon: Icon, tone, note }) => (
          <article className={'dash-kpi-card dash-kpi-' + tone} key={label}>
            <div className="dash-kpi-top">
              <span className="dash-kpi-label">{label}</span>
              <div className={'dash-kpi-icon ' + tone}><Icon size={17} strokeWidth={1.8} /></div>
            </div>
            <div className="dash-kpi-copy">
              <strong>{value}</strong>
              {note && <small>{note}</small>}
            </div>
            <div className="dash-kpi-accent" aria-hidden="true" />
          </article>
        ))}
      </div>

      {loading && <div className="dash-state"><span className="dash-loader" />{labels.loading}</div>}

      {!loading && data && total === 0 && <div className="dash-empty"><Database size={20} /><div><strong>{labels.empty}</strong><span>{pt ? 'Os indicadores serão preenchidos quando os canais começarem a receber feedbacks.' : 'Analytics will populate when connected channels start receiving feedback.'}</span></div></div>}

      <div className="dash-analytics-grid">
        <section className="panel dash-sentiment-panel">
          <div className="panel-header"><div><span className="panel-kicker">{pt ? 'ANÁLISE' : 'ANALYSIS'}</span><h2>{labels.overview}</h2></div><span className="dash-panel-meta">{sentimentTotal ? number(sentimentTotal) + (pt ? ' feedbacks' : ' feedbacks') : '—'}</span></div>
          <div className="dash-sentiment-total"><strong>{data?.kpis.positive_percent == null ? '—' : data.kpis.positive_percent.toFixed(1) + '%'}</strong><span>{labels.positive}</span></div>
          <div className="dash-sentiment-bar" aria-label={labels.overview}>
            <span className="positive" style={{ width: sentimentTotal ? (data!.sentiment.positive / sentimentTotal * 100) + '%' : '0%' }} />
            <span className="neutral" style={{ width: sentimentTotal ? (data!.sentiment.neutral / sentimentTotal * 100) + '%' : '0%' }} />
            <span className="negative" style={{ width: sentimentTotal ? (data!.sentiment.negative / sentimentTotal * 100) + '%' : '0%' }} />
          </div>
          <div className="dash-sentiment-legend">
            <span><i className="positive" />{pt ? 'Positivo' : 'Positive'} <b>{number(data?.sentiment.positive ?? 0)}</b></span>
            <span><i className="neutral" />{pt ? 'Neutro' : 'Neutral'} <b>{number(data?.sentiment.neutral ?? 0)}</b></span>
            <span><i className="negative" />{pt ? 'Negativo' : 'Negative'} <b>{number(data?.sentiment.negative ?? 0)}</b></span>
          </div>
        </section>

        <section className="panel dash-trend-panel">
          <div className="panel-header"><div><span className="panel-kicker">{pt ? 'TENDÊNCIA' : 'TREND'}</span><h2>{labels.trend}</h2></div><span className="dash-panel-meta">{labels.timezone}</span></div>
          {chartSeries.length ? <div className="dash-bars" role="img" aria-label={labels.trend}>
            {chartSeries.map((item, index) => {
              const showDate = range === '90d' || range === '7d' || index % 5 === 0 || index === chartSeries.length - 1;
              return <div className="dash-bar-column" key={item.date} title={dateLabel(item.date, locale) + ': ' + number(item.total)}>
                <div className="dash-bar-track"><span style={{ height: Math.max(item.total ? 3 : 0, item.total / maxDaily * 100) + '%' }} /></div>
                <small>{showDate ? dateLabel(item.date, locale) : ''}</small>
              </div>;
            })}
          </div> : <div className="dash-chart-empty">{loading ? ' ' : labels.empty}</div>}
        </section>
      </div>

      <CollectiveTopics language={language} data={data?.collective_topics ?? null} />

      <section className="panel dash-integrations-panel">
        <div className="panel-header"><div><span className="panel-kicker">{pt ? 'CONECTIVIDADE' : 'CONNECTIVITY'}</span><h2>{labels.integrations}</h2></div><button className="see-all" onClick={() => onNavigate('sources')}>{labels.sources} <TrendingUp size={14} /></button></div>
        <div className="dash-integration-summary">
          <div><strong>{number(data?.integrations.connected ?? 0)}</strong><span>{labels.connected}</span></div>
          <div><strong>{number(data?.integrations.error ?? 0)}</strong><span>{labels.errors}</span></div>
          <div><strong>{number(data?.integrations.pending ?? 0)}</strong><span>{labels.pending}</span></div>
          <div><strong>{number(data?.integrations.total ?? 0)}</strong><span>{pt ? 'Total' : 'Total'}</span></div>
        </div>
        {data?.integrations.items.length ? <div className="dash-integration-list">
          {data.integrations.items.map((item) => {
            const connected = item.status === 'connected';
            const failed = item.status === 'error';
            const status = connected ? (pt ? 'Conectada' : 'Connected') : failed ? (pt ? 'Com erro' : 'Error') : (pt ? 'Pendente' : 'Pending');
            return <article className="dash-integration-row" key={item.id}>
              <span className={'dash-integration-status ' + (connected ? 'ok' : failed ? 'error' : 'pending')}>{connected ? <CheckCircle2 size={15} /> : failed ? <AlertCircle size={15} /> : <Clock3 size={15} />}</span>
              <div><strong>{item.display_name || item.provider}</strong><small>{item.provider}</small></div>
              <span className={'dash-integration-label ' + (connected ? 'ok' : failed ? 'error' : 'pending')}>{status}</span>
              <small className="dash-integration-sync">{item.last_sync_at ? labels.lastSync + ': ' + new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.last_sync_at)) : (pt ? 'Sem sincronização' : 'No sync yet')}</small>
            </article>;
          })}
        </div> : !loading && <div className="dash-no-integrations">{labels.noIntegrations}</div>}
      </section>
    </div>
  );
}
