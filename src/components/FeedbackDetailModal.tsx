import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Translation } from '@/i18n';
import { Icon, type IconName } from '@/components/icons';
import { getAuthToken, supabase } from '@/lib/supabase';

export type FeedbackChannel = 'appstore' | 'x' | 'support' | 'youtube';
export type FeedbackSentiment = 'positive' | 'neutral' | 'negative' | 'mixed';
export type TeamId = 'product' | 'engineering' | 'support' | 'design';

export type FeedbackAnalysisDetails = {
  sentimentEvidence?: string[];
  sentimentAspects?: Array<{ aspect: string; sentiment: 'positive' | 'negative' | 'neutral'; evidence: string[] }>;
  intent?: { label: string; confidence?: number; evidence?: string[] };
  emotionalIntensity?: number;
  rootCause?: { hypothesis: string; contributingFactors?: string[]; evidence?: string[]; needsInvestigation?: boolean };
  impact?: { experience?: string; retention?: string; reputation?: string; operations?: string; confidence?: number; evidence?: string[] };
  recommendations?: Array<{ action: string; title: string; rationale: string; evidence?: string[] }>;
  relatedPatterns?: { matchCount?: number; summary?: string; feedbackIds?: string[] };
  confidenceNotes?: string[];
};

export type FeedbackItem = {
  author: string;
  handle: string;
  channel: FeedbackChannel;
  sentiment: FeedbackSentiment;
  category: string;
  urgency: string;
  time: string;
  text: string;
  subject?: string;
  metadata?: Record<string, unknown>;
  source?: string;
  url?: string;
  id?: string;
  analysis?: {
    urgency: number;
    sentiment: number;
    confidence: number;
    topics: string[];
    summary: string;
    reasons: string[];
    model?: string;
    schemaVersion?: string;
    details?: FeedbackAnalysisDetails;
  };
};

export type FeedbackActionState = {
  ticket?: string;
  team?: TeamId;
  escalated?: boolean;
  roadmap?: boolean;
  replied?: boolean;
  resolved?: boolean;
};

const FD_TEAMS: TeamId[] = ['product', 'engineering', 'support', 'design'];

export function fdTicketId(index: number) {
  return `PRD-${480 + index}`;
}

function fdTone(score: number) {
  if (score >= 85) return 'critical';
  if (score >= 65) return 'high';
  if (score >= 35) return 'medium';
  return 'low';
}

function fdInitials(name: string) {
  return name.split(' ').slice(0, 2).map((part) => part[0]).join('');
}

function FdGauge({ value, label }: { value: number; label: string }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const dash = (Math.max(0, Math.min(100, value)) / 100) * circumference;
  return (
    <svg className="fd-gauge-svg" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label={`${label}: ${value}/100`}>
      <circle cx="60" cy="60" r={radius} fill="none" stroke="rgba(148,163,184,.18)" strokeWidth="9" />
      <circle
        cx="60"
        cy="60"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${circumference}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="60" textAnchor="middle" dominantBaseline="central" className="fd-gauge-value">{value}</text>
    </svg>
  );
}

function FdMeter({ label, value, valueLabel }: { label: string; value: number; valueLabel?: string }) {
  return (
    <div className="fd-meter">
      <div className="fd-meter-head">
        <span>{label}</span>
        <strong>{valueLabel ?? `${value}%`}</strong>
      </div>
      <div className="fd-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label={label}>
        <i style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

function FeedbackDetailModal({
  t,
  item,
  index,
  position,
  total,
  actions,
  onChange,
  onClose,
  onPrev,
  onNext,
}: {
  t: Translation;
  item: FeedbackItem;
  index: number;
  position: number;
  total: number;
  actions: FeedbackActionState;
  onChange: (patch: Partial<FeedbackActionState>) => void;
  onClose: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const d = t.feedbackDetail;
  // Display only the analysis actually returned for this feedback; never substitute demo data.
  const [analysisOverride, setAnalysisOverride] = useState<FeedbackItem['analysis']>();
  const analysis = analysisOverride ?? item.analysis;
  const [analyzing, setAnalyzing] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const channelLabel = item.channel === 'youtube' ? 'YouTube' : item.channel === 'appstore' ? t.inbox.channelAppStore : item.channel === 'x' ? t.inbox.channelX : t.inbox.channelSupport;
  const sentimentLabel = item.sentiment === 'positive' ? t.inbox.sentimentPositive : item.sentiment === 'neutral' ? t.inbox.sentimentNeutral : item.sentiment === 'mixed' ? t.inbox.sentimentMixed : t.inbox.sentimentNegative;
  const originMeta = item.metadata ?? {};
  const originValue = (...keys: string[]) => {
    for (const key of keys) {
      const value = originMeta[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return undefined;
  };
  const originTitle = originValue('contentTitle', 'videoTitle', 'postTitle', 'title', 'name') || item.subject;
  const originType = originValue('contentType', 'postType', 'mediaType') ||
    (item.source === 'youtube' ? 'Vídeo' :
      item.source === 'zendesk' ? 'Ticket de suporte' :
      item.source === 'x' ? 'Publicação' :
      ['appstore', 'playstore'].includes(item.source ?? '') ? 'Avaliação do aplicativo' : undefined);
  const isHttpUrl = (value: unknown): value is string =>
    typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'));
  const imageKeys = new Set(['thumbnailUrl', 'thumbnail_url', 'imageUrl', 'image_url', 'thumbnail', 'image', 'previewImage', 'preview_image', 'coverUrl', 'cover_url']);
  const findImageUrl = (value: unknown, depth = 0): string | undefined => {
    if (!value || typeof value !== 'object' || depth > 3) return undefined;
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (imageKeys.has(key) && isHttpUrl(nested)) return nested;
      if (nested && typeof nested === 'object') {
        const found = findImageUrl(nested, depth + 1);
        if (found) return found;
      }
    }
    return undefined;
  };
  const rawThumbnail = originValue('thumbnailUrl', 'thumbnail_url', 'imageUrl', 'image_url', 'thumbnail') || findImageUrl(originMeta);
  const videoId = originValue('videoId', 'video_id');
  // YouTube's public thumbnail endpoint is a reliable fallback when the API
  // omits thumbnail metadata or the stored record predates enrichment.
  const fallbackYouTubeThumbnail = item.source === 'youtube' && videoId
    ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`
    : undefined;
  const originThumbnail = (isHttpUrl(rawThumbnail) ? rawThumbnail : undefined) || fallbackYouTubeThumbnail;
  const rawOriginUrl = item.url || originValue('contentUrl', 'permalink', 'sourceUrl', 'url', 'link', 'storeUrl');
  const originUrl = isHttpUrl(rawOriginUrl) ? rawOriginUrl : undefined;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', onKeyDown);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [onClose]);

  function notify(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }

  async function runAIAnalysis() {
    if (!item.id || !/^\d+$/.test(item.id) || analyzing) return;
    setAnalyzing(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error(t.language === 'PT' ? 'Não foi possível validar sua sessão.' : 'Could not validate your session.');
      const { data: memberships, error: membershipError } = await supabase.from('organization_members').select('organization_id').eq('user_id', auth.user.id);
      if (membershipError || !memberships || memberships.length !== 1) throw new Error(t.language === 'PT' ? 'Não foi possível identificar o Workspace.' : 'Could not identify the workspace.');
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'x-organization-id': memberships[0].organization_id, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'analyze', feedbackId: item.id }),
        cache: 'no-store',
      });
      const payload = await response.json() as { analysis?: { sentiment?: { score?: number }; urgency?: { score?: number; reasons?: string[] }; confidence?: number; topics?: string[]; summary?: string; model?: string; schemaVersion?: string; details?: FeedbackAnalysisDetails }; error?: { message?: string } };
      if (!response.ok || !payload.analysis) throw new Error(payload.error?.message || (t.language === 'PT' ? 'Não foi possível analisar este feedback.' : 'Could not analyze this feedback.'));
      setAnalysisOverride({
        urgency: payload.analysis.urgency?.score ?? 0,
        sentiment: Math.round(((payload.analysis.sentiment?.score ?? 0) + 1) * 50),
        confidence: Math.round((payload.analysis.confidence ?? 0) * 100),
        topics: payload.analysis.topics ?? [],
        summary: payload.analysis.summary ?? '',
        reasons: payload.analysis.urgency?.reasons ?? [],
        model: payload.analysis.model,
        schemaVersion: payload.analysis.schemaVersion,
        details: payload.analysis.details,
      });
      notify(t.language === 'PT' ? 'Análise de IA atualizada.' : 'AI analysis updated.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'AI analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  const ticketEligible = item.sentiment === 'negative' || item.sentiment === 'mixed' || item.sentiment === 'neutral';
  const [creatingTicket, setCreatingTicket] = useState(false);

  async function createTicket() {
    if (actions.ticket || !ticketEligible || creatingTicket || !item.id || !/^\\d+$/.test(item.id)) return;
    setCreatingTicket(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const { data: memberships, error: membershipError } = await supabase.from('organization_members').select('organization_id').eq('user_id', auth.user.id);
      if (membershipError || !memberships || memberships.length !== 1) throw new Error(t.language === 'PT' ? 'Não foi possível identificar o Workspace.' : 'Could not identify the Workspace.');
      const organizationId = memberships[0].organization_id as string;
      const { data: existing, error: existingError } = await supabase.from('inbox_tickets').select('id,ticket_number').eq('organization_id', organizationId).eq('feedback_id', Number(item.id)).maybeSingle();
      if (existingError) throw existingError;
      let ticket = existing;
      if (!ticket) {
        const categoryText = (item.category || '').toLowerCase();
        const category = /question|doubt|dúvida|pergunta/.test(categoryText) ? 'question'
          : /bug|error|erro|technical|técnic/.test(categoryText) ? 'bug'
          : (item.sentiment === 'negative' || item.sentiment === 'mixed') ? 'negative_feedback' : 'other';
        const priority = item.urgency === 'high' || item.urgency === 'critical' ? (item.urgency === 'critical' ? 'urgent' : 'high') : 'medium';
        const title = (item.subject || item.text || (t.language === 'PT' ? 'Acompanhar feedback' : 'Follow up feedback')).trim().slice(0, 240);
        const { data: created, error: createError } = await supabase.from('inbox_tickets').insert({
          organization_id: organizationId,
          feedback_id: Number(item.id),
          title: title.length >= 3 ? title : (t.language === 'PT' ? 'Acompanhar feedback' : 'Follow up feedback'),
          description: item.text || '',
          category,
          priority,
          status: 'open',
          assigned_team: actions.team ?? null,
          created_by: auth.user.id,
          updated_by: auth.user.id,
        }).select('id,ticket_number').single();
        if (createError) throw createError;
        ticket = created;
      }
      const reference = 'CL-' + String(ticket.ticket_number).padStart(6, '0');
      onChange({ ticket: reference });
      setToast(d.toast.ticket.replace('{id}', reference));
    } catch (error) {
      notify(error instanceof Error ? error.message : (t.language === 'PT' ? 'Não foi possível criar o ticket.' : 'Could not create the ticket.'));
    } finally {
      setCreatingTicket(false);
    }
  }

  function assign(team: TeamId) {
    onChange({ team });
    setAssignOpen(false);
    notify(d.toast.assigned.replace('{team}', d.teams[team]));
  }

  function escalate() {
    if (actions.escalated) return;
    onChange({ escalated: true });
    notify(d.toast.escalated);
  }

  function addToRoadmap() {
    if (actions.roadmap) return;
    onChange({ roadmap: true });
    notify(d.toast.roadmap);
  }

  async function sendReply() {
    if (replyText.trim().length === 0 || !item.id || !/^\\d+$/.test(item.id)) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { notify(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.'); return; }
    const { data: memberships, error: membershipError } = await supabase.from('organization_members').select('organization_id').eq('user_id', auth.user.id);
    if (membershipError || !memberships || memberships.length !== 1) { notify(t.language === 'PT' ? 'Não foi possível identificar o Workspace.' : 'Could not identify the Workspace.'); return; }
    const { error } = await supabase.from('inbox_replies').insert({ organization_id: memberships[0].organization_id, feedback_id: Number(item.id), author_id: auth.user.id, reply_type: 'manual', status: 'draft', body: replyText.trim() });
    if (error) { notify(t.language === 'PT' ? 'Não foi possível salvar o rascunho.' : 'Could not save the draft.'); return; }
    setReplyOpen(false);
    setReplyText('');
    notify(t.language === 'PT' ? 'Rascunho salvo. Nenhuma mensagem foi enviada.' : 'Draft saved. No message was sent.');
  }

  function toggleResolved() {
    if (actions.resolved) {
      onChange({ resolved: false });
      notify(d.toast.reopened);
    } else {
      onChange({ resolved: true });
      notify(d.toast.resolved);
    }
  }

  const score = analysis ? analysis.urgency : item.urgency === 'high' ? 85 : item.urgency === 'medium' ? 50 : 15;
  const tone = fdTone(score);

  const statusChips: { key: string; icon: IconName; text: string }[] = [];
  if (actions.ticket) statusChips.push({ key: 'ticket', icon: 'ticket', text: d.status.ticket.replace('{id}', actions.ticket) });
  if (actions.team) statusChips.push({ key: 'team', icon: 'userPlus', text: d.status.assigned.replace('{team}', d.teams[actions.team]) });
  if (actions.escalated) statusChips.push({ key: 'esc', icon: 'alert', text: d.status.escalated });
  if (actions.roadmap) statusChips.push({ key: 'road', icon: 'flag', text: d.status.roadmap });
  if (actions.replied) statusChips.push({ key: 'rep', icon: 'reply', text: d.status.replied });
  if (actions.resolved) statusChips.push({ key: 'res', icon: 'checkCircle', text: d.status.resolved });

  return createPortal(
    <div
      className="fd-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="fd-panel" ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="fd-title">
        <header className="fd-head">
          <div className="fd-head-title">
            <h2 id="fd-title">{d.title}</h2>
            <span>{d.positionOf.replace('{current}', String(position)).replace('{total}', String(total))}</span>
          </div>
          <div className="fd-head-actions">
            <button type="button" className="fd-icon-btn" aria-label={d.previous} disabled={!onPrev} onClick={() => { onPrev?.(); bodyRef.current?.scrollTo(0, 0); }}>
              <Icon name="chevronLeft" size={18} />
            </button>
            <button type="button" className="fd-icon-btn" aria-label={d.next} disabled={!onNext} onClick={() => { onNext?.(); bodyRef.current?.scrollTo(0, 0); }}>
              <Icon name="chevronRight" size={18} />
            </button>
            <button type="button" className="fd-icon-btn" aria-label={d.close} onClick={onClose}>
              <Icon name="x" size={18} />
            </button>
          </div>
        </header>

        <div className="fd-body" ref={bodyRef}>
          <div className="fd-author">
            <span className="fd-avatar">{fdInitials(item.author)}</span>
            <div className="fd-author-info">
              <strong>{item.author}</strong>
              <span>{item.handle} · {item.time}</span>
            </div>
          </div>
          <div className="fd-chips">
            {item.id && <span className="fd-chip" title={t.language === 'PT' ? 'Identificador do feedback' : 'Feedback identifier'}>ID {item.id}</span>}
            <span className="fd-chip">{channelLabel}</span>
            <span className={`fd-chip sentiment ${item.sentiment}`}>{sentimentLabel}</span>
            <span className="fd-chip">{item.category}</span>
          </div>

          {statusChips.length > 0 && (
            <div className="fd-status" aria-live="polite">
              {statusChips.map((chip) => (
                <span className="fd-status-chip" key={chip.key}><Icon name={chip.icon} size={13} /> {chip.text}</span>
              ))}
            </div>
          )}

          <section className="fd-section fd-origin-section">
            <h3>Origem do feedback</h3>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 }}>
              {originThumbnail && (
                originUrl ? (
                  <a href={originUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir conteúdo original" style={{ display: 'block', flex: '0 0 112px' }}>
                    <img src={originThumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} style={{ display: 'block', width: 112, height: 72, objectFit: 'cover', borderRadius: 8 }} />
                  </a>
                ) : (
                  <img src={originThumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = 'none'; }} style={{ display: 'block', flex: '0 0 112px', width: 112, height: 72, objectFit: 'cover', borderRadius: 8 }} />
                )
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                {originTitle && <strong style={{ display: 'block', marginBottom: 4 }}>{originTitle}</strong>}
                {originType && <span style={{ display: 'block', opacity: .72, fontSize: 12, marginBottom: 6 }}>{originType}</span>}
                {originUrl ? (
                  <a href={originUrl} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: 'anywhere', fontSize: 13 }}>
                    Abrir conteúdo original ↗
                  </a>
                ) : (
                  <span style={{ display: 'block', fontSize: 13, opacity: .65 }}>Link da origem indisponível nesta integração</span>
                )}
              </div>
            </div>
          </section>

          <section className="fd-section">
            <h3>{d.original}</h3>
            <blockquote className="fd-quote">{item.text}</blockquote>
          </section>

          <section className="fd-section fd-urgency">
            <div className="fd-section-head">
              <h3>{d.urgencyScore}</h3>
              <button type="button" className="fd-action primary" onClick={runAIAnalysis} disabled={analyzing || !item.id || !/^\\d+$/.test(item.id)}>
                <Icon name="sparkles" size={15} />
                {analyzing ? (t.language === 'PT' ? 'Analisando…' : 'Analyzing…') : (t.language === 'PT' ? 'Analisar com IA' : 'Analyze with AI')}
              </button>
            </div>
            <div className="fd-urgency-grid">
              <div className={`fd-gauge ${tone}`}>
                <FdGauge value={score} label={d.urgencyScore} />
                <span className="fd-level">{d.urgencyLevels[tone]}</span>
              </div>
              {analysis && (
                <div className="fd-meters">
                  <FdMeter label={d.metrics.sentiment} value={analysis.sentiment} valueLabel={`${analysis.sentiment}% · ${sentimentLabel}`} />
                  <FdMeter label={d.metrics.confidence} value={analysis.confidence} />
                </div>
              )}
            </div>
            {analysis?.topics?.length ? (
              <div className="fd-facts"><span><Icon name="sparkles" size={14} /> {analysis.topics.length} {d.topics.toLowerCase()}</span></div>
            ) : null}
          </section>

          <section className="fd-section">
            <h3>{d.quickActions}</h3>
            <div className="fd-actions">
              <button type="button" className={`fd-action primary ${actions.ticket ? 'done' : ''}`} onClick={createTicket} disabled={Boolean(actions.ticket) || !ticketEligible || creatingTicket}>
                <Icon name={actions.ticket ? 'check' : 'ticket'} size={16} />
                {actions.ticket ? d.status.ticket.replace('{id}', actions.ticket) : creatingTicket ? (t.language === 'PT' ? 'Criando…' : 'Creating…') : d.actions.ticket}
              </button>
              <button type="button" className={`fd-action ${actions.team ? 'done' : ''}`} aria-expanded={assignOpen} onClick={() => { setAssignOpen((v) => !v); setReplyOpen(false); }}>
                <Icon name="userPlus" size={16} />
                {actions.team ? d.status.assigned.replace('{team}', d.teams[actions.team]) : d.actions.assign}
              </button>
              <button type="button" className={`fd-action ${actions.escalated ? 'done' : ''}`} onClick={escalate} disabled={Boolean(actions.escalated)}>
                <Icon name={actions.escalated ? 'check' : 'alert'} size={16} />
                {actions.escalated ? d.status.escalated : d.actions.escalate}
              </button>
              <button type="button" className={`fd-action ${actions.roadmap ? 'done' : ''}`} onClick={addToRoadmap} disabled={Boolean(actions.roadmap)}>
                <Icon name={actions.roadmap ? 'check' : 'flag'} size={16} />
                {actions.roadmap ? d.status.roadmap : d.actions.roadmap}
              </button>
              <button type="button" className={`fd-action ${actions.replied ? 'done' : ''}`} aria-expanded={replyOpen} onClick={() => { setReplyOpen((v) => !v); setAssignOpen(false); }}>
                <Icon name="reply" size={16} />
                {actions.replied ? d.status.replied : d.actions.reply}
              </button>
              <button type="button" className={`fd-action ${actions.resolved ? 'resolved' : ''}`} onClick={toggleResolved}>
                <Icon name={actions.resolved ? 'rotate' : 'checkCircle'} size={16} />
                {actions.resolved ? d.actions.reopen : d.actions.resolve}
              </button>
            </div>

            {assignOpen && (
              <div className="fd-assign" role="group" aria-label={d.assignTitle}>
                <span>{d.assignTitle}</span>
                <div className="fd-assign-options">
                  {FD_TEAMS.map((team) => (
                    <button
                      key={team}
                      type="button"
                      className={`fd-team ${actions.team === team ? 'active' : ''}`}
                      onClick={() => assign(team)}
                    >
                      {d.teams[team]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {replyOpen && (
              <div className="fd-reply">
                <label htmlFor="fd-reply-text">{d.replyTitle}</label>
                <textarea
                  id="fd-reply-text"
                  rows={5}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                <small>{d.replyHint}</small>
                <button type="button" className="fd-action primary" onClick={sendReply} disabled={replyText.trim().length === 0}>
                  <Icon name="reply" size={16} /> {t.language === 'PT' ? 'Salvar rascunho' : 'Save draft'}
                </button>
              </div>
            )}
          </section>

          {analysis && (analysis.summary || analysis.topics.length > 0 || analysis.reasons.length > 0 || analysis.details) && (
            <section className="fd-section">
              <h3><Icon name="sparkles" size={14} /> {d.analysisTitle}</h3>
              {analysis.model && (
                <div className="fd-analysis-origin">
                  <span className="fd-analysis-origin-dot" />
                  <span>{analysis.model === 'clarithmia-sim-1'
                    ? (t.language === 'PT' ? 'Análise preliminar por regras · não é um modelo de IA generativa' : 'Preliminary rule-based analysis · not a generative AI model')
                    : (t.language === 'PT' ? 'Análise processada' : 'Processed analysis')}</span>
                  {analysis.schemaVersion && <small>v{analysis.schemaVersion}</small>}
                </div>
              )}
              <div className="fd-analysis">
                {analysis.summary && (
                  <div>
                    <h4>{t.language === 'PT' ? 'Síntese' : 'Summary'}</h4>
                    <p>{analysis.summary}</p>
                  </div>
                )}
                {analysis.details?.sentimentAspects?.length ? (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Aspectos do sentimento' : 'Sentiment aspects'}</h4>
                    {analysis.details.sentimentAspects.map((aspect, aspectIndex) => (
                      <div className="fd-recommendation" key={aspectIndex}>
                        <div>
                          <strong>{aspect.aspect}</strong>
                          <p>{aspect.sentiment === 'positive' ? t.inbox.sentimentPositive : aspect.sentiment === 'negative' ? t.inbox.sentimentNegative : t.inbox.sentimentNeutral}</p>
                          {aspect.evidence.length ? <p className="fd-analysis-evidence">{aspect.evidence.join(' · ')}</p> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
                {analysis.details?.intent && (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Intenção identificada' : 'Detected intent'}</h4>
                    <p>{analysis.details.intent.label.replace(/_/g, ' ')}</p>
                    {analysis.details.intent.evidence?.length ? <ul className="fd-steps">{analysis.details.intent.evidence.map((e) => <li key={e}>{e}</li>)}</ul> : null}
                  </div>
                )}
                {analysis.details?.emotionalIntensity !== undefined && (
                  <div>
                    <h4>{t.language === 'PT' ? 'Intensidade emocional' : 'Emotional intensity'}</h4>
                    <FdMeter label={t.language === 'PT' ? 'Intensidade' : 'Intensity'} value={analysis.details.emotionalIntensity} />
                  </div>
                )}
                {analysis.details?.rootCause && (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Causa provável' : 'Likely cause'}</h4>
                    <p>{analysis.details.rootCause.hypothesis}</p>
                    {analysis.details.rootCause.needsInvestigation && <small>{t.language === 'PT' ? 'Hipótese a investigar — não é uma causa confirmada.' : 'Hypothesis to investigate — not a confirmed cause.'}</small>}
                    {analysis.details.rootCause.contributingFactors?.length ? <ul className="fd-steps">{analysis.details.rootCause.contributingFactors.map((x) => <li key={x}>{x}</li>)}</ul> : null}
                    {analysis.details.rootCause.evidence?.length ? <p className="fd-analysis-evidence">{(t.language === 'PT' ? 'Evidências: ' : 'Evidence: ') + analysis.details.rootCause.evidence.join(' · ')}</p> : null}
                  </div>
                )}
                {analysis.reasons.length > 0 && (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Sinais que influenciaram a classificação de urgência' : 'Signals influencing urgency classification'}</h4>
                    <ul className="fd-steps">{analysis.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
                  </div>
                )}
                {analysis.details?.impact && (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Impacto potencial' : 'Potential impact'}</h4>
                    {(['experience', 'retention', 'reputation', 'operations'] as const).map((key) => analysis.details?.impact?.[key] ? (
                      <p key={key}><strong>{({ experience: t.language === 'PT' ? 'Experiência' : 'Experience', retention: t.language === 'PT' ? 'Retenção' : 'Retention', reputation: t.language === 'PT' ? 'Reputação' : 'Reputation', operations: t.language === 'PT' ? 'Operação' : 'Operations' })[key]}:</strong> {analysis.details.impact?.[key]}</p>
                    ) : null)}
                    {analysis.details.impact.evidence?.length ? <p className="fd-analysis-evidence">{(t.language === 'PT' ? 'Base: ' : 'Basis: ') + analysis.details.impact.evidence.join(' · ')}</p> : null}
                  </div>
                )}
                {analysis.details?.recommendations?.length ? (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Próximas ações sugeridas' : 'Suggested next actions'}</h4>
                    {analysis.details.recommendations.map((recommendation, recommendationIndex) => (
                      <div className="fd-recommendation" key={recommendationIndex}>
                        <div><strong>{recommendation.title}</strong><p>{recommendation.rationale}</p></div>
                        {recommendation.action === 'create_ticket' || recommendation.action === 'investigate' ? (
                          <button type="button" onClick={createTicket} disabled={Boolean(actions.ticket) || !ticketEligible || creatingTicket}>{t.language === 'PT' ? 'Criar ticket' : 'Create ticket'}</button>
                        ) : recommendation.action === 'escalate' ? (
                          <button type="button" onClick={escalate} disabled={Boolean(actions.escalated)}>{t.language === 'PT' ? 'Escalar' : 'Escalate'}</button>
                        ) : recommendation.action === 'add_to_roadmap' ? (
                          <button type="button" onClick={addToRoadmap} disabled={Boolean(actions.roadmap)}>{t.language === 'PT' ? 'Adicionar ao roadmap' : 'Add to roadmap'}</button>
                        ) : recommendation.action === 'draft_reply' ? (
                          <button type="button" onClick={() => { setReplyOpen(true); setAssignOpen(false); }}>{t.language === 'PT' ? 'Preparar resposta' : 'Prepare reply'}</button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                {analysis.details?.relatedPatterns && (
                  <div className="fd-analysis-card">
                    <h4>{t.language === 'PT' ? 'Padrões relacionados' : 'Related patterns'}</h4>
                    {analysis.details.relatedPatterns.matchCount !== undefined && <p>{analysis.details.relatedPatterns.matchCount} {t.language === 'PT' ? 'feedback(s) relacionado(s)' : 'related feedback item(s)'}</p>}
                    {analysis.details.relatedPatterns.summary && <p>{analysis.details.relatedPatterns.summary}</p>}
                  </div>
                )}
                {analysis.topics.length > 0 && (
                  <div>
                    <h4>{d.topics}</h4>
                    <div className="fd-chips">
                      {analysis.topics.map((topic) => <span className="fd-chip" key={topic}>{topic}</span>)}
                    </div>
                  </div>
                )}
                <div className="fd-analysis-confidence">
                  <strong>{t.language === 'PT' ? 'Confiabilidade e limites' : 'Confidence and limitations'}</strong>
                  <span>{t.language === 'PT' ? 'Confiança do classificador atual' : 'Current classifier confidence'}: {analysis.confidence}%</span>
                  {analysis.details?.confidenceNotes?.map((note, noteIndex) => <small key={noteIndex}>{note}</small>)}
                  {(!analysis.details || !analysis.details.intent || !analysis.details.rootCause || !analysis.details.impact) && (
                    <small>{t.language === 'PT' ? 'Intenção, impacto e causa detalhada ainda não são fornecidos pelo analisador atual.' : 'Intent, impact and detailed root cause are not yet provided by the current analyzer.'}</small>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>

        {toast && (
          <div className="fd-toast" role="status" aria-live="polite">
            <Icon name="check" size={15} />
            <span>{toast}</span>
          </div>
        )}
      </aside>
    </div>,
    document.body,
  );
}

export default FeedbackDetailModal;
