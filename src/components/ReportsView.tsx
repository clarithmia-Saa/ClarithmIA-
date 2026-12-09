import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  MessageSquare,
  Star,
  ShieldCheck,
  BarChart3,
  Download,
  TrendingUp,
  Cloud,
  Tag,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import type { Translation } from '@/i18n';
import { fetchReports, type ReportsData } from '@/lib/reports';
import { getAuthToken, supabase } from '@/lib/supabase';

type RangeId = '7d' | '30d' | 'quarter';

function getPeriod(range: RangeId): { from: Date; to: Date } {
  const to = new Date();
  const from = new Date(to);
  if (range === '7d') from.setDate(from.getDate() - 6);
  else if (range === '30d') from.setDate(from.getDate() - 29);
  else {
    from.setMonth(Math.floor(from.getMonth() / 3) * 3, 1);
    from.setHours(0, 0, 0, 0);
  }
  return { from, to };
}

function errorMessage(error: unknown, pt: boolean): string {
  const code = error instanceof Error ? error.message : '';
  const messages: Record<string, [string, string]> = {
    AUTH_REQUIRED: ['Sua sessão expirou. Entre novamente para consultar os relatórios.', 'Your session expired. Sign in again to view reports.'],
    ORGANIZATION_REQUIRED: ['Nenhuma organização foi encontrada para esta conta.', 'No organization was found for this account.'],
    MULTIPLE_ORGANIZATIONS: ['Esta conta possui mais de uma organização. Selecione uma organização antes de consultar os relatórios.', 'This account belongs to multiple organizations. Select an organization before viewing reports.'],
    ORGANIZATION_LOOKUP_FAILED: ['Não foi possível verificar a organização desta conta.', 'Unable to verify this account’s organization.'],
    INVALID_RESPONSE: ['O servidor retornou uma resposta inválida.', 'The server returned an invalid response.'],
  };
  return messages[code]?.[pt ? 0 : 1] ?? (pt
    ? 'Não foi possível carregar os relatórios. Verifique sua conexão e tente novamente.'
    : 'Unable to load reports. Check your connection and try again.');
}

function ReportsView({ t, organizationId }: { t: Translation; organizationId: string | null }) {
  const pt = t.language === 'PT';
  const [range, setRange] = useState<RangeId>('30d');
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'csv' | 'pdf' | 'xlsx' | 'pptx' | null>(null);
  const loadReports = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    const period = getPeriod(range);
    try {
      const result = await fetchReports(period.from, period.to, signal, organizationId);
      if (!signal.aborted) setReports(result);
    } catch (error) {
      if (!signal.aborted) setLoadError(errorMessage(error, pt));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [range, pt, organizationId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadReports(controller.signal);
    return () => controller.abort();
  }, [loadReports]);

  async function createReportsArtifact(format: 'csv' | 'pdf' | 'xlsx' | 'pptx') {
    if (!reports || loading || exporting) return;
    setExporting(format);
    setExportStatus(null);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('AUTH_REQUIRED');
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error('AUTH_REQUIRED');
      if (!organizationId) throw new Error('ORGANIZATION_REQUIRED');

      const columns = [
        { key: 'section', label: pt ? 'Seção' : 'Section' },
        { key: 'indicator', label: pt ? 'Indicador' : 'Indicator' },
        { key: 'count', label: pt ? 'Quantidade' : 'Count' },
        { key: 'percent', label: pt ? 'Percentual' : 'Percentage' },
        { key: 'details', label: pt ? 'Detalhes' : 'Details' },
      ];
      const rows: Array<Record<string, unknown>> = [];
      const add = (section: string, indicator: string, count: unknown = '', percent: unknown = '', details: unknown = '') => {
        rows.push({ section, indicator, count, percent, details });
      };
      const pct = (value: number | null) => value === null ? '' : new Intl.NumberFormat(pt ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 }).format(value) + '%';
      add(pt ? 'Período' : 'Period', pt ? 'Intervalo' : 'Range', '', '', reports.period.from + ' — ' + reports.period.to);
      add(pt ? 'Período' : 'Period', pt ? 'Fuso horário' : 'Time zone', '', '', reports.period.timezone);
      add(pt ? 'Filtros' : 'Filters', pt ? 'Origem' : 'Source', '', '', reports.filters.source ?? (pt ? 'Todos' : 'All'));
      add(pt ? 'Filtros' : 'Filters', pt ? 'Canal' : 'Channel', '', '', reports.filters.channel ?? (pt ? 'Todos' : 'All'));
      add(pt ? 'Filtros' : 'Filters', pt ? 'Sentimento' : 'Sentiment', '', '', reports.filters.sentiment ?? (pt ? 'Todos' : 'All'));
      add(pt ? 'Filtros' : 'Filters', pt ? 'Categoria' : 'Category', '', '', reports.filters.category ?? (pt ? 'Todas' : 'All'));
      add(pt ? 'Indicadores' : 'Metrics', pt ? 'Total de feedbacks' : 'Total feedback', reports.kpis.total_feedback);
      add(pt ? 'Indicadores' : 'Metrics', pt ? 'Alta urgência' : 'High urgency', reports.kpis.high_urgency_count);
      add(pt ? 'Indicadores' : 'Metrics', pt ? 'Críticos' : 'Critical', reports.kpis.critical_count);
      add(pt ? 'Resolução Inbox' : 'Inbox resolution', pt ? 'Feedbacks acompanhados' : 'Tracked feedback', reports.inbox_resolution.tracked_feedback_count);
      add(pt ? 'Resolução Inbox' : 'Inbox resolution', pt ? 'Feedbacks resolvidos' : 'Resolved feedback', reports.inbox_resolution.resolved_feedback_count);
      add(pt ? 'Resolução Inbox' : 'Inbox resolution', pt ? 'Taxa entre acompanhados' : 'Rate among tracked', '', pct(reports.inbox_resolution.resolution_rate_tracked_percent));
      add(pt ? 'Resolução Inbox' : 'Inbox resolution', pt ? 'Mediana de resolução (horas)' : 'Median resolution (hours)', reports.inbox_resolution.median_resolution_hours ?? '');
      for (const [key, label] of [['total', pt ? 'Tickets totais' : 'Total tickets'], ['open', pt ? 'Tickets abertos' : 'Open tickets'], ['in_progress', pt ? 'Em andamento' : 'In progress'], ['waiting', pt ? 'Aguardando' : 'Waiting'], ['resolved', pt ? 'Tickets resolvidos' : 'Resolved tickets'], ['closed', pt ? 'Tickets encerrados' : 'Closed tickets']] as const) add(pt ? 'Ciclo de tickets' : 'Ticket lifecycle', label, reports.tickets[key]);
      for (const [key, label] of [['positive', pt ? 'Positivo' : 'Positive'], ['neutral', pt ? 'Neutro' : 'Neutral'], ['negative', pt ? 'Negativo' : 'Negative'], ['mixed', pt ? 'Misto' : 'Mixed']] as const) {
        const item = reports.sentiment_distribution[key];
        add(pt ? 'Sentimento' : 'Sentiment', label, item?.count ?? 0, pct(item?.percent ?? null));
      }
      for (const item of reports.channel_distribution) add(pt ? 'Canais' : 'Channels', item.channel, item.count, pct(item.percent));
      for (const item of reports.source_distribution) add(pt ? 'Origens' : 'Sources', item.source, item.count, pct(item.percent));
      for (const item of reports.category_distribution) add(pt ? 'Categorias' : 'Categories', item.category, item.count, pct(item.percent));
      for (const item of reports.topic_distribution) add(pt ? 'Tópicos' : 'Topics', item.topic, item.count, pct(item.percent));
      add(pt ? 'Cobertura de dados' : 'Data coverage', pt ? 'Feedbacks com avaliação' : 'Feedback with rating', reports.data_coverage.rating_count, pct(reports.kpis.total_feedback ? reports.data_coverage.rating_count / reports.kpis.total_feedback * 100 : null));
      add(pt ? 'Cobertura de dados' : 'Data coverage', pt ? 'Análise estruturada disponível' : 'Structured analysis available', reports.data_coverage.structured_analysis_count, pct(reports.kpis.total_feedback ? reports.data_coverage.structured_analysis_count / reports.kpis.total_feedback * 100 : null));
      for (const item of reports.urgency_distribution) add(pt ? 'Urgência' : 'Urgency', item.level, item.count, pct(item.percent));
      for (const item of reports.trend) add(pt ? 'Tendência diária' : 'Daily trend', item.date, item.total, '', (pt ? 'Positivo' : 'Positive') + ': ' + item.positive + '; ' + (pt ? 'Neutro' : 'Neutral') + ': ' + item.neutral + '; ' + (pt ? 'Negativo' : 'Negative') + ': ' + item.negative + '; ' + (pt ? 'Misto' : 'Mixed') + ': ' + item.mixed);

      const title = (pt ? 'Relatório ClarithmIA ' : 'ClarithmIA Report ') + new Date(reports.period.to).toISOString().slice(0, 10);
      const summary = (pt ? 'Relatório de ' : 'Report for ') + reports.period.from + ' — ' + reports.period.to + ' · ' + reports.kpis.total_feedback + (pt ? ' feedbacks' : ' feedback records');
      const createResponse = await fetch('/api/ai/artifacts?format=' + format, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'x-organization-id': organizationId, 'content-type': 'application/json' },
        body: JSON.stringify({ title, summary, source: 'reports', locale: pt ? 'pt-BR' : 'en-US', document: { title, columns, rows }, snapshot: { periodFrom: reports.period.from, periodTo: reports.period.to, timezone: reports.period.timezone, totalFeedback: reports.kpis.total_feedback, formatVersion: 1 } }),
        cache: 'no-store',
      });
      const created = await createResponse.json() as { artifact?: { id: string; title?: string }; error?: { message?: string } };
      if (!createResponse.ok || !created.artifact?.id) throw new Error(created.error?.message || 'ARTIFACT_CREATE_FAILED');

      const downloadResponse = await fetch('/api/ai/artifacts?id=' + encodeURIComponent(created.artifact.id), {
        headers: { authorization: 'Bearer ' + token, 'x-organization-id': organizationId }, cache: 'no-store',
      });
      if (!downloadResponse.ok) throw new Error('ARTIFACT_DOWNLOAD_FAILED');
      const objectUrl = URL.createObjectURL(await downloadResponse.blob());
      const anchor = document.createElement('a');
      anchor.href = objectUrl; anchor.download = title + '.' + format;
      anchor.style.display = 'none'; document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setExportStatus(pt ? 'Arquivo gerado e salvo nos arquivos do AI Studio.' : 'File generated and saved in AI Studio.');
    } catch (error) {
      setExportStatus(error instanceof Error ? error.message : (pt ? 'Não foi possível gerar o arquivo.' : 'Could not generate the file.'));
    } finally {
      setExporting(null);
    }
  }

  const handleExportCsv = () => { void createReportsArtifact('csv'); };
  const handleExportPdf = () => { void createReportsArtifact('pdf'); };
  const handleExportXlsx = () => { void createReportsArtifact('xlsx'); };
  const handleExportPptx = () => { void createReportsArtifact('pptx'); };

  const rangeOptions = [
    { id: '7d' as RangeId, label: pt ? 'Últimos 7 dias' : 'Last 7 days' },
    { id: '30d' as RangeId, label: pt ? 'Últimos 30 dias' : 'Last 30 days' },
    { id: 'quarter' as RangeId, label: pt ? 'Este trimestre' : 'This quarter' },
  ];

  const trend = useMemo(() => {
    const rows = reports?.trend.filter((item) => item.total > 0) ?? [];
    if (rows.length <= 12) return rows;
    return Array.from({ length: 12 }, (_, index) => rows[Math.round(index * (rows.length - 1) / 11)]);
  }, [reports]);

  const positive = trend.map((item) => item.total ? Math.round(item.positive / item.total * 1000) / 10 : 0);
  const mixed = trend.map((item) => item.total ? Math.round(item.mixed / item.total * 1000) / 10 : 0);
  const negative = trend.map((item) => item.total ? Math.round(item.negative / item.total * 1000) / 10 : 0);
  const channelRows = reports?.channel_distribution ?? [];
  const maxChannel = Math.max(1, ...channelRows.map((item) => item.count));
  const locale = pt ? 'pt-BR' : 'en-US';
  const formatNumber = (value: number) => new Intl.NumberFormat(locale).format(value);
  const channelIcons = [Cloud, Tag, BarChart3, MessageSquare];
  const channelColors = ['#8de7d2', '#7ba8e8', '#7cc8db', '#d4a84a'];

  return (
    <div className="reports-view">
      <div className="reports-header">
        <div>
          <p className="panel-kicker"><FileText size={13} /> {t.reports.kicker}</p>
          <h1 className="reports-title">{t.reports.title}</h1>
          <p className="reports-subtitle">{t.reports.subtitle}</p>
        </div>
        <div className="reports-actions">
          <div className="reports-range" role="tablist" aria-label={pt ? 'Período do relatório' : 'Report period'}>
            {rangeOptions.map((opt) => (
              <button
                key={opt.id}
                className={`reports-range-pill ${range === opt.id ? 'active' : ''}`}
                onClick={() => setRange(opt.id)}
                role="tab"
                aria-selected={range === opt.id}
                disabled={loading}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loadError && (
        <div className="reports-state reports-error" role="alert">
          <AlertCircle size={17} />
          <span>{loadError}</span>
          <button type="button" onClick={() => {
            const controller = new AbortController();
            void loadReports(controller.signal);
          }}>
            <RefreshCw size={14} /> {pt ? 'Tentar novamente' : 'Try again'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="reports-loading" aria-busy="true" aria-label={pt ? 'Carregando relatórios' : 'Loading reports'}>
          <div className="reports-loading-card" />
          <div className="reports-loading-card" />
          <div className="reports-loading-card" />
          <div className="reports-loading-card" />
        </div>
      ) : (
        <>
          <div className="reports-metrics">
            <div className="report-metric-card">
              <div className="metric-icon cyan"><MessageSquare size={19} /></div>
              <div className="metric-content">
                <span>{pt ? 'Volume de feedbacks' : 'Total feedback volume'}</span>
                <div><strong>{reports ? formatNumber(reports.kpis.total_feedback) : '—'}</strong></div>
                <small className="metric-note">{pt ? 'Registros no período selecionado' : 'Records in the selected period'}</small>
              </div>
            </div>
            <div className="report-metric-card">
              <div className="metric-icon gold"><Star size={19} /></div>
              <div className="metric-content">
                <span>{pt ? 'NPS / Satisfação' : 'NPS / Satisfaction'}</span>
                <div><strong>—</strong></div>
                <small className="metric-note">{pt ? 'Indisponível: escala de avaliação não verificada' : 'Unavailable: rating scale not verified'}</small>
              </div>
            </div>
            <div className="report-metric-card">
              <div className="metric-icon cyan"><ShieldCheck size={19} /></div>
              <div className="metric-content">
                <span>{pt ? 'Taxa de resolução' : 'Resolution rate'}</span>
                <div><strong>{reports?.inbox_resolution.resolution_rate_tracked_percent == null ? '—' : `${reports.inbox_resolution.resolution_rate_tracked_percent.toFixed(1)}%`}</strong></div>
                <small className="metric-note">{pt ? `${formatNumber(reports?.inbox_resolution.resolved_feedback_count ?? 0)} de ${formatNumber(reports?.inbox_resolution.tracked_feedback_count ?? 0)} feedbacks acompanhados no Inbox` : `${formatNumber(reports?.inbox_resolution.resolved_feedback_count ?? 0)} of ${formatNumber(reports?.inbox_resolution.tracked_feedback_count ?? 0)} feedback tracked in Inbox`}</small>
              </div>
            </div>
            <div className="report-metric-card">
              <div className="metric-icon gold"><BarChart3 size={19} /></div>
              <div className="metric-content">
                <span>{pt ? 'Canais com feedback' : 'Channels with feedback'}</span>
                <div><strong>{reports ? formatNumber(channelRows.length) : '—'}</strong></div>
                <small className="metric-note">{pt ? 'Canais presentes nos dados do período' : 'Channels represented in this period'}</small>
              </div>
            </div>
          </div>

          {reports && reports.kpis.total_feedback === 0 && (
            <div className="reports-state reports-empty" role="status">
              <MessageSquare size={18} />
              <span>{pt ? 'Nenhum feedback encontrado neste período. Os indicadores serão preenchidos quando houver dados.' : 'No feedback was found for this period. Metrics will populate when data is available.'}</span>
            </div>
          )}

          <div className="reports-charts">
            <section className="panel reports-chart-panel">
              <div className="panel-header">
                <div>
                  <span className="panel-kicker"><TrendingUp size={13} /> {t.reports.trendKicker}</span>
                  <h2>{t.reports.trendTitle}</h2>
                </div>
                <div className="legend">
                  <span><i className="legend-dot positive" /> {t.dashboard.positive}</span>
                  <span><i className="legend-dot negative" /> {t.dashboard.negative}</span>
                  <span><i className="legend-dot" style={{ background: '#a78bdb' }} /> {pt ? 'Misto' : 'Mixed'}</span>
                </div>
              </div>
              {trend.length ? (
                <>
                  <div className="chart-summary">
                    <div>
                      <strong>{positive[positive.length - 1].toFixed(1)}%</strong>
                      <span>{pt ? 'Positivos no último dia com dados' : 'Positive on the latest day with data'}</span>
                    </div>
                    <div className="summary-caption">{pt ? 'Percentual diário calculado a partir dos feedbacks reais' : 'Daily percentage calculated from actual feedback records'}</div>
                  </div>
                  <TrendChart
                    days={trend.map((item) => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(item.date + 'T00:00:00Z')))}
                    positive={positive}
                    negative={negative}
                    mixed={mixed}
                  />
                </>
              ) : (
                <div className="reports-chart-empty">{pt ? 'Sem dados de tendência para este período.' : 'No trend data for this period.'}</div>
              )}
            </section>

            <section className="panel reports-channel-panel">
              <div className="panel-header">
                <div>
                  <span className="panel-kicker"><BarChart3 size={13} /> {t.reports.channelKicker}</span>
                  <h2>{t.reports.channelTitle}</h2>
                </div>
              </div>
              {channelRows.length ? (
                <div className="channel-bars">
                  {channelRows.map((item, index) => {
                    const Icon = channelIcons[index % channelIcons.length];
                    const pct = item.percent;
                    return (
                      <div className="channel-bar-row" key={item.channel}>
                        <span className={`source-icon ${['green', 'blue', 'sky', 'gold'][index % 4]}`}><Icon size={15} /></span>
                        <span className="channel-bar-label">{item.channel}</span>
                        <div className="channel-bar-track">
                          <div className="channel-bar-fill" style={{ width: `${Math.max(0, Math.min(100, item.count / maxChannel * 100))}%`, background: channelColors[index % channelColors.length] }} />
                        </div>
                        <strong>{pct === null ? '—' : `${pct.toFixed(1)}%`}</strong>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="reports-chart-empty">{pt ? 'A distribuição por canal aparecerá quando houver feedbacks.' : 'Channel distribution will appear when feedback is available.'}</div>
              )}
            </section>
          </div>
        </>
      )}

      <div className="reports-charts reports-distribution-grid">
        <section className="panel reports-channel-panel" aria-labelledby="reports-sentiment-title">
          <div className="panel-header">
            <div>
              <span className="panel-kicker"><MessageSquare size={13} /> {pt ? 'DISTRIBUIÇÃO' : 'DISTRIBUTION'}</span>
              <h2 id="reports-sentiment-title">{pt ? 'Distribuição de sentimento' : 'Sentiment distribution'}</h2>
            </div>
          </div>
          {reports && Object.values(reports.sentiment_distribution).some((item) => item.count > 0) ? (
            <div className="channel-bars">
              {(['positive', 'neutral', 'negative'] as const).map((key, index) => {
                const item = reports.sentiment_distribution[key] ?? { count: 0, percent: null };
                const color = ['#8de7d2', '#91a4b2', '#e58b8b'][index];
                return (
                  <div className="channel-bar-row" key={key}>
                    <span className="channel-bar-label">{key === 'positive' ? t.dashboard.positive : key === 'neutral' ? (pt ? 'Neutro' : 'Neutral') : t.dashboard.negative}</span>
                    <div className="channel-bar-track" role="progressbar" aria-label={key} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent ?? 0}>
                      <div className="channel-bar-fill" style={{ width: `${Math.max(0, Math.min(100, item.percent ?? 0))}%`, background: color }} />
                    </div>
                    <strong>{formatNumber(item.count)} <small>{item.percent === null ? '—' : `${item.percent.toFixed(1)}%`}</small></strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="reports-chart-empty">{pt ? 'A distribuição de sentimento aparecerá quando houver feedback classificado.' : 'Sentiment distribution will appear when classified feedback is available.'}</div>
          )}
        </section>

        <section className="panel reports-channel-panel" aria-labelledby="reports-urgency-title">
          <div className="panel-header">
            <div>
              <span className="panel-kicker"><AlertCircle size={13} /> {pt ? 'PRIORIDADE' : 'PRIORITY'}</span>
              <h2 id="reports-urgency-title">{pt ? 'Distribuição de urgência' : 'Urgency distribution'}</h2>
            </div>
          </div>
          {reports && reports.urgency_distribution.some((item) => item.count > 0) ? (
            <div className="channel-bars">
              {reports.urgency_distribution.map((item, index) => {
                const color = ['#8de7d2', '#d4a84a', '#e58b8b'][index % 3];
                return (
                  <div className="channel-bar-row" key={item.level}>
                    <span className="channel-bar-label">{item.level}</span>
                    <div className="channel-bar-track" role="progressbar" aria-label={item.level} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent ?? 0}>
                      <div className="channel-bar-fill" style={{ width: `${Math.max(0, Math.min(100, item.percent ?? 0))}%`, background: color }} />
                    </div>
                    <strong>{formatNumber(item.count)} <small>{item.percent === null ? '—' : `${item.percent.toFixed(1)}%`}</small></strong>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="reports-chart-empty">{pt ? 'A distribuição de urgência aparecerá quando houver feedback com prioridade registrada.' : 'Urgency distribution will appear when feedback with recorded priority is available.'}</div>
          )}
        </section>
      </div>

      <div className="reports-charts reports-distribution-grid">
        <DistributionPanel title={pt ? 'Distribuição por origem' : 'Source distribution'} labelKey="source" rows={reports?.source_distribution ?? []} formatNumber={formatNumber} pt={pt} />
        <DistributionPanel title={pt ? 'Distribuição por categoria' : 'Category distribution'} labelKey="category" rows={reports?.category_distribution ?? []} formatNumber={formatNumber} pt={pt} />
        <DistributionPanel title={pt ? 'Tópicos recorrentes' : 'Recurring topics'} labelKey="topic" rows={reports?.topic_distribution ?? []} formatNumber={formatNumber} pt={pt} />
      </div>
      {reports && (
        <section className="panel reports-channel-panel" aria-labelledby="reports-coverage-title">
          <div className="panel-header">
            <div>
              <span className="panel-kicker"><AlertCircle size={13} /> {pt ? 'QUALIDADE DOS DADOS' : 'DATA COVERAGE'}</span>
              <h2 id="reports-coverage-title">{pt ? 'Cobertura de dados disponíveis' : 'Available data coverage'}</h2>
            </div>
          </div>
          <div className="channel-bars">
            <div className="channel-bar-row">
              <span className="channel-bar-label">{pt ? 'Feedbacks com avaliação' : 'Feedback with rating'}</span>
              <div className="channel-bar-track"><div className="channel-bar-fill" style={{ width: `${reports.kpis.total_feedback ? reports.data_coverage.rating_count / reports.kpis.total_feedback * 100 : 0}%`, background: '#d4a84a' }} /></div>
              <strong>{formatNumber(reports.data_coverage.rating_count)} / {formatNumber(reports.kpis.total_feedback)}</strong>
            </div>
            <div className="channel-bar-row">
              <span className="channel-bar-label">{pt ? 'Análise estruturada disponível' : 'Structured analysis available'}</span>
              <div className="channel-bar-track"><div className="channel-bar-fill" style={{ width: `${reports.kpis.total_feedback ? reports.data_coverage.structured_analysis_count / reports.kpis.total_feedback * 100 : 0}%`, background: '#7ba8e8' }} /></div>
              <strong>{formatNumber(reports.data_coverage.structured_analysis_count)} / {formatNumber(reports.kpis.total_feedback)}</strong>
            </div>
          </div>
          <p className="summary-caption">{pt
            ? 'Cobertura indica apenas presença dos campos. Rating não é NPS/CSAT validado e análise estruturada não representa satisfação.'
            : 'Coverage indicates field presence only. Rating is not validated NPS/CSAT, and structured analysis is not customer satisfaction.'}</p>
        </section>
      )}

      <section className="panel reports-export-panel">
        <div className="reports-export-info">
          <span className="panel-kicker"><Download size={13} /> {t.reports.exportKicker}</span>
          <h2>{t.reports.exportTitle}</h2>
          <p>{pt ? 'Exporte o snapshot carregado, mantendo o período e os dados exibidos neste relatório.' : 'Export the loaded snapshot, preserving the period and data shown in this report.'}</p>
        </div>
        <div className="reports-export-actions">
          <button className="reports-export-btn" type="button" onClick={handleExportCsv} disabled={!reports || loading || exporting !== null} aria-busy={exporting === 'csv'}>
            <Download size={16} /> {exporting === 'csv' ? (pt ? 'Preparando…' : 'Preparing…') : t.reports.exportCsv}
          </button>
          <button className="reports-export-btn pdf" type="button" onClick={handleExportPdf} disabled={!reports || loading || exporting !== null}>
            <Download size={16} /> {t.reports.exportPdf}
          </button>
          <button className="reports-export-btn xlsx" type="button" onClick={handleExportXlsx} disabled={!reports || loading || exporting !== null} aria-busy={exporting === 'xlsx'}>
            <Download size={16} /> {pt ? 'Exportar Excel' : 'Export Excel'}
          </button>
          <button className="reports-export-btn pptx" type="button" onClick={handleExportPptx} disabled={!reports || loading || exporting !== null} aria-busy={exporting === 'pptx'}>
            <Download size={16} /> {exporting === 'pptx' ? (pt ? 'Preparando…' : 'Preparing…') : (pt ? 'Exportar PowerPoint' : 'Export PowerPoint')}
          </button>
        </div>
        {exportStatus && <p className="reports-export-status" role="status">{exportStatus}</p>}
      </section>
    </div>
  );
}

function DistributionPanel({ title, labelKey, rows, formatNumber, pt }: {
  title: string;
  labelKey: 'source' | 'category' | 'topic';
  rows: Array<{ source?: string; category?: string; topic?: string; count: number; percent: number | null }>;
  formatNumber: (value: number) => string;
  pt: boolean;
}) {
  const max = Math.max(1, ...rows.map(row => row.count));
  return (
    <section className="panel reports-channel-panel">
      <div className="panel-header">
        <div><span className="panel-kicker">{pt ? 'DISTRIBUIÇÃO' : 'DISTRIBUTION'}</span><h2>{title}</h2></div>
      </div>
      {rows.length ? (
        <div className="channel-bars">
          {rows.slice(0, 8).map((row, index) => {
            const label = String(row[labelKey] ?? (pt ? 'Não classificado' : 'Unclassified'));
            return (
              <div className="channel-bar-row" key={label}>
                <span className="channel-bar-label">{label}</span>
                <div className="channel-bar-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={row.count}>
                  <div className="channel-bar-fill" style={{ width: `${Math.max(0, Math.min(100, row.count / max * 100))}%`, background: ['#8de7d2','#7ba8e8','#d4a84a','#d99aa2'][index % 4] }} />
                </div>
                <strong>{formatNumber(row.count)} <small>{row.percent === null ? '—' : `${row.percent.toFixed(1)}%`}</small></strong>
              </div>
            );
          })}
        </div>
      ) : <div className="reports-chart-empty">{pt ? 'Sem dados disponíveis para esta dimensão.' : 'No data available for this dimension.'}</div>}
    </section>
  );
}

function TrendChart({ days, positive, negative, mixed }: { days: readonly string[]; positive: number[]; negative: number[]; mixed: number[] }) {
  const w = 700;
  const h = 200;
  const pad = 10;
  const stepX = days.length > 1 ? (w - pad * 2) / (days.length - 1) : 0;
  const toY = (value: number) => h - pad - (value / 100) * (h - pad * 2);
  const points = (values: number[]) => values.map((value, index) => [pad + index * stepX, toY(value)] as const);
  const smoothPath = (pts: readonly (readonly [number, number])[]) => {
    if (!pts.length) return '';
    if (pts.length === 1) return `M ${pts[0][0]},${pts[0][1]}`;
    let path = `M ${pts[0][0]},${pts[0][1]}`;
    for (let index = 1; index < pts.length; index++) {
      const [px, py] = pts[index - 1];
      const [cx, cy] = pts[index];
      const midpoint = (px + cx) / 2;
      path += ` C ${midpoint},${py} ${midpoint},${cy} ${cx},${cy}`;
    }
    return path;
  };
  const positivePoints = points(positive);
  const negativePoints = points(negative);
  const mixedPoints = points(mixed);
  const positivePath = smoothPath(positivePoints);
  const negativePath = smoothPath(negativePoints);
  const mixedPath = smoothPath(mixedPoints);
  const positiveFill = positivePoints.length > 1
    ? `${positivePath} L ${positivePoints[positivePoints.length - 1][0]},${h} L ${positivePoints[0][0]},${h} Z`
    : '';

  return (
    <div className="chart-wrap">
      <div className="chart-y"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
      <svg className="chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Positive and negative feedback trend">
        <defs>
          <linearGradient id="trendPosFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#8de7d2" stopOpacity=".22" />
            <stop offset="1" stopColor="#8de7d2" stopOpacity="0" />
          </linearGradient>
        </defs>
        {positiveFill && <path d={positiveFill} fill="url(#trendPosFill)" />}
        <path className="line-negative" d={negativePath} />
        <path d={mixedPath} fill="none" stroke="#a78bdb" strokeWidth="2.5" strokeDasharray="5 4" />
        <path className="line-positive" d={positivePath} />
        {positivePoints.length > 0 && <circle cx={positivePoints[positivePoints.length - 1][0]} cy={positivePoints[positivePoints.length - 1][1]} r="4" className="point-positive" />}
        {negativePoints.length > 0 && <circle cx={negativePoints[negativePoints.length - 1][0]} cy={negativePoints[negativePoints.length - 1][1]} r="4" className="point-negative" />}
      </svg>
      <div className="chart-x">{days.map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
    </div>
  );
}

export default ReportsView;
