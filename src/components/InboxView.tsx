import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Translation } from '@/i18n';
import { Icon, type IconName } from '@/components/icons';
import { PLATFORM_ICONS, type PlatformId } from '@/components/platforms';
import { getAuthToken, supabase } from '@/lib/supabase';
import FeedbackDetailModal, {
  type FeedbackActionState,
  type FeedbackItem,
  type FeedbackAnalysisDetails,
  type FeedbackSentiment,
  type FeedbackChannel,
} from '@/components/FeedbackDetailModal';

type ActionsMap = Record<string, FeedbackActionState>;

const SENTIMENT_ICONS: Record<FeedbackSentiment, IconName> = {
  positive: 'heart',
  neutral: 'minus',
  negative: 'alert',
  mixed: 'sparkles',
};

function IntegrationMark({ provider, size = 14 }: { provider: string; size?: number }) {
  const normalized = provider.toLowerCase().replace(/[-_]/g, '');
  const markProps = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true as const };
  if (normalized === 'instagram') return (
    <svg {...markProps} fill="none">
      <defs><linearGradient id="inbox-instagram-brand" x1="3" y1="21" x2="21" y2="3" gradientUnits="userSpaceOnUse"><stop stopColor="#FFB13D"/><stop offset=".48" stopColor="#E1306C"/><stop offset="1" stopColor="#833AB4"/></linearGradient></defs>
      <rect x="3" y="3" width="18" height="18" rx="5.5" stroke="url(#inbox-instagram-brand)" strokeWidth="2.4"/>
      <circle cx="12" cy="12" r="4.1" stroke="#E1306C" strokeWidth="2.1"/>
      <circle cx="17.6" cy="6.6" r="1.35" fill="#F77737"/>
    </svg>
  );
  if (normalized === 'tiktok') return (
    <svg {...markProps} fill="none">
      <path d="M14.4 3.2v11.1a4.1 4.1 0 1 1-3.1-4" stroke="#25F4EE" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M17.2 5.4c.6 1.7 1.8 2.7 3.4 3" stroke="#FE2C55" strokeWidth="3.1" strokeLinecap="round"/>
      <path d="M15.8 3.2v11.1a4.1 4.1 0 1 1-3.1-4" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M18.6 5.4c.6 1.7 1.8 2.7 3.4 3" stroke="#fff" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
  if (normalized === 'youtube') return (
    <svg {...markProps}>
      <rect x="2" y="5" width="20" height="14" rx="4.2" fill="#FF0033"/>
      <path d="m10 8.5 6 3.5-6 3.5v-7Z" fill="#fff"/>
    </svg>
  );
  if (normalized === 'x' || normalized === 'twitter') return (
    <svg {...markProps} fill="currentColor" style={{ color: '#fff' }}>
      <path d="M17.5 3h3l-7.1 8.1L21.7 21h-6l-4.7-6.1L5.6 21H2.5l7.6-8.7L2.3 3h6.1l4.3 5.6L17.5 3zm-1 16h1.7L7.5 4.7H5.7L16.5 19z"/>
    </svg>
  );
  if (normalized === 'appstore') return (
    <svg {...markProps}>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#0A84FF"/>
      <path d="m8 17 5.9-10M5.8 13.2h12.4M10.1 17l5.9-10" stroke="#fff" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
  if (normalized === 'playstore' || normalized === 'googleplay') return (
    <svg {...markProps}>
      <path d="M4 2.8c-.6.3-1 1-1 1.9v14.6c0 .9.4 1.6 1 1.9l9-9.2L4 2.8Z" fill="#34A853"/>
      <path d="m4 2.8 11.8 6.9-2.8 2.3-9-9.2Z" fill="#4285F4"/>
      <path d="m4 21.2 11.8-6.9-2.8-2.3-9 9.2Z" fill="#EA4335"/>
      <path d="m13 12 2.8-2.3 4.1 2.4c.9.5.9 1.3 0 1.8l-4.1 2.4L13 12Z" fill="#FBBC04"/>
    </svg>
  );
  if (normalized === 'facebook') return (
    <svg {...markProps}>
      <circle cx="12" cy="12" r="10" fill="#0866FF"/>
      <path d="M13.5 21v-7.7h2.6l.4-3h-3V8.4c0-.9.3-1.5 1.5-1.5h1.6V4.2c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1Z" fill="#fff"/>
    </svg>
  );
  if (normalized === 'linkedin') return (
    <svg {...markProps}>
      <rect x="2" y="2" width="20" height="20" rx="3" fill="#0A66C2"/>
      <path d="M7.1 9.5v7.7M7.1 6.8v.1M11 17.2v-7.7m0 3.3c.5-2.6 5.9-3 5.9.6v3.8" stroke="#fff" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
  const normalizedPlatform = (normalized === 'zendesk' ? 'support' : normalized) as PlatformId;
  const BrandIcon = PLATFORM_ICONS[normalizedPlatform];
  const brandColor: Record<string, string> = {
    support: '#20A88A', zendesk: '#20A88A', webhook: '#AAB5BC',
  };
  return BrandIcon
    ? <span style={{ color: brandColor[normalized] ?? '#AAB5BC', display: 'inline-flex' }}><BrandIcon size={size} /></span>
    : <Icon name="plug" size={size} />;
}

type InboxFilterOption = { id: string; label: string; icon?: ReactNode; tone?: string };

function InboxFilterDropdown({ label, value, options, onChange }: {
  label: string; value: string; options: InboxFilterOption[]; onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const selectedOption = options.find((option) => option.id === value) ?? options[0];
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div className={`inbox-filter-select${open ? " is-open" : ""}`} ref={root}>
      <button type="button" className="inbox-filter-trigger" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={() => setOpen((current) => !current)}>
        <span className="inbox-filter-trigger-copy"><small>{label}</small><strong>{selectedOption?.label}</strong></span>
        <span className={'dash-filter-chevron' + (open ? ' open' : '')} aria-hidden="true" />
      </button>
      {open && <div className="inbox-filter-menu" role="listbox" aria-label={label}>
        {options.map((option) => <button type="button" role="option" aria-selected={option.id === value} key={option.id}
          className={'inbox-filter-option' + (option.id === value ? ' selected' : '') + (option.tone ? ' tone-' + option.tone : '')}
          onClick={() => { onChange(option.id); setOpen(false); }}>
          <span className="inbox-filter-option-copy">{option.icon}{option.label}</span>
          <span className="dash-filter-check" aria-hidden="true">{option.id === value ? '✓' : ''}</span>
        </button>)}
      </div>}
    </div>
  );
}

function InboxMultiFilter({ label, options, selected, onToggle }: {
  label: string; options: InboxFilterOption[]; selected: string[]; onToggle: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const count = selected.length;
  return (
    <section className="inbox-multi-filter">
      <button type="button" className="inbox-multi-filter-heading" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
        <span><strong>{label}</strong><small>{count ? (count + ' ' + (count === 1 ? 'selecionado' : 'selecionados')) : 'Todos'}</small></span>
        <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={17} />
      </button>
      {expanded && <div className="inbox-multi-filter-options">
        {options.map((option) => <label key={option.id} className="inbox-multi-filter-option">
          <input type="checkbox" checked={selected.includes(option.id)} onChange={() => onToggle(option.id)} />
          <span>{option.icon}{option.label}</span>
        </label>)}
      </div>}
    </section>
  );
}

function initials(name: string): string {
  return name.split(' ').slice(0, 2).map((part) => part[0]).join('');
}

function InboxView({
  t,
  organizationId,
  actions,
  onActionsChange,
}: {
  t: Translation;
  organizationId: string | null;
  actions: ActionsMap;
  onActionsChange: (updater: (prev: ActionsMap) => ActionsMap) => void;
}) {
  const [sentimentFilter, setSentimentFilter] = useState<string[]>([]);
  const [urgencyFilter, setUrgencyFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  const [intentFilter, setIntentFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [teamFilter, setTeamFilter] = useState<string[]>([]);
  const [channelFilter, setChannelFilter] = useState<string[]>([]);
  const [periodFilter, setPeriodFilter] = useState<string[]>([]);
  const [actionFilter, setActionFilter] = useState<string[]>([]);
  const [knownChannels, setKnownChannels] = useState<string[]>([]);
  const [knownCategories, setKnownCategories] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const requestSequence = useRef(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [archivedIds, setArchivedIds] = useState<Set<string>>(new Set());
  const [archiveExpiries, setArchiveExpiries] = useState<Record<string, string>>({});
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archivePending, setArchivePending] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showFilterPage, setShowFilterPage] = useState(false);
  const [bulkSelected, setBulkSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    function handleInboxShortcut(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target?.isContentEditable;
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) { event.preventDefault(); searchInputRef.current?.focus(); return; }
      if (typing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() === 'j' || event.key.toLowerCase() === 'k') {
        if (!filtered.length) return;
        event.preventDefault();
        const current = selected === null ? -1 : filtered.findIndex((entry) => entry.originalIndex === selected);
        const next = event.key.toLowerCase() === 'j' ? Math.min(filtered.length - 1, current + 1) : Math.max(0, current < 0 ? 0 : current - 1);
        setSelected(filtered[next].originalIndex);
      }
      if (event.key === 'Escape' && selected !== null) setSelected(null);
    }
    window.addEventListener('keydown', handleInboxShortcut);
    return () => window.removeEventListener('keydown', handleInboxShortcut);
  }, [filtered, selected]);
  const loadFeedbacks = useCallback(async (offset = 0, append = false, query = '') => {
    const requestId = ++requestSequence.current;
    if (offset === 0) setLoading(true); else setLoadingMore(true);
    setLoadError(null);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('Sua sessão expirou. Entre novamente.');
      const params = new URLSearchParams({ limit: '50', offset: String(offset) });
      if (query.trim()) params.set('q', query.trim());
      if (sentimentFilter.length) params.set('sentiment', sentimentFilter.join(','));
      if (urgencyFilter.length) params.set('urgency', urgencyFilter.join(','));
      if (categoryFilter.length) params.set('category', categoryFilter.join(','));
      if (intentFilter.length) params.set('intent', intentFilter.join(','));
      if (statusFilter.length) params.set('status', statusFilter.join(','));
      if (teamFilter.length) params.set('team', teamFilter.join(','));
      if (channelFilter.length) params.set('source', channelFilter.join(','));
      if (periodFilter.length) params.set('since', new Date(Date.now() - Math.max(...periodFilter.map(Number)) * 86400000).toISOString());
      if (actionFilter.length) params.set('action', actionFilter.join(','));
      const response = await fetch('/api/feedback?' + params.toString(), {
        headers: { authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      const payload = await response.json() as {
        feedbacks?: Array<{ id: string; source: string; channel: string; author: { name: string; handle?: string }; subject?: string; text: string; url?: string; metadata?: Record<string, unknown>; createdAt: string; receivedAt?: string; sentiment: 'positive' | 'neutral' | 'negative' | 'mixed' | 'critical'; category: string; urgency: string; urgencyScore: number; sentimentScore: number; confidence: number; topics: string[]; summary: string; urgencyReasons: string[]; analysisModel?: string; analysisSchemaVersion?: string; analysisDetails?: FeedbackAnalysisDetails; replyStatus?: 'not_required' | 'not_eligible' | 'pending' | 'processing' | 'draft_available' | 'retryable_failed' | 'terminal_failed' }>;
        categories?: string[]; pagination?: { nextOffset: number | null }; error?: { message?: string };
      };
      if (!response.ok) throw new Error(payload.error?.message || 'Não foi possível carregar os feedbacks.');
      const rows = (payload.feedbacks ?? []).map((item) => ({
        author: item.author.name || 'Unknown', handle: item.author.handle || '',
        channel: (item.channel || item.source || 'support') as FeedbackChannel,
        sentiment: item.sentiment === 'critical' ? 'negative' : item.sentiment, category: item.category,
        urgency: item.urgency,
        time: new Intl.DateTimeFormat(t.language === 'PT' ? 'pt-BR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.createdAt)),
        receivedAt: item.receivedAt || item.createdAt,
        text: item.text, subject: item.subject, source: item.source, url: item.url, metadata: item.metadata ?? {}, id: item.id, replyStatus: item.replyStatus,
        analysis: { urgency: item.urgencyScore, sentiment: item.sentimentScore, confidence: Math.round(item.confidence * 100), topics: item.topics, summary: item.summary, reasons: item.urgencyReasons, model: item.analysisModel, schemaVersion: item.analysisSchemaVersion, details: item.analysisDetails },
      } as FeedbackItem));
      if (requestId !== requestSequence.current) return;
      setFeedbacks((previous) => append ? [...previous, ...rows] : rows);
      setKnownChannels((previous) => Array.from(new Set([...previous, ...rows.map((row) => String(row.source || row.channel || 'support'))])));
      if (Array.isArray(payload.categories)) setKnownCategories(payload.categories.filter((value) => typeof value === 'string' && Boolean(value.trim())));
      else setKnownCategories((previous) => Array.from(new Set([...previous, ...rows.map((row) => row.category).filter((value): value is string => Boolean(value?.trim()))])));
      setNextOffset(payload.pagination?.nextOffset ?? null);
    } catch (error) {
      if (requestId !== requestSequence.current) return;
      setLoadError(error instanceof Error ? error.message : 'Falha ao carregar feedbacks.');
      if (!append) setFeedbacks([]);
    } finally {
      if (requestId === requestSequence.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [t.language, sentimentFilter, urgencyFilter, categoryFilter, intentFilter, statusFilter, teamFilter, channelFilter, periodFilter, actionFilter]);

  useEffect(() => {
    let active = true;
    setArchivedIds(new Set());
    if (!organizationId) {
      setLoadError(t.language === 'PT' ? 'Workspace não identificado. Atualize a página e tente novamente.' : 'Workspace not identified. Refresh and try again.');
      return () => { active = false; };
    }
    void (async () => {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const { data: membership, error: membershipError } = await supabase.from('organization_members')
        .select('organization_id').eq('user_id', auth.user.id).eq('organization_id', organizationId).maybeSingle();
      if (membershipError) throw membershipError;
      if (!membership) throw new Error(t.language === 'PT' ? 'Você não tem acesso a este Workspace.' : 'You do not have access to this Workspace.');
      const { data: rows, error: stateError } = await supabase.from('inbox_feedback_state')
        .select('feedback_id,assigned_team,ticket_reference,is_escalated,is_roadmap,is_resolved,is_archived,archive_expires_at')
        .eq('organization_id', organizationId);
      if (stateError) throw stateError;
      if (!active) return;
      const { data: manualDrafts, error: draftsError } = await supabase.from('inbox_replies')
        .select('feedback_id')
        .eq('organization_id', organizationId)
        .eq('reply_type', 'manual')
        .eq('status', 'draft');
      if (draftsError) throw draftsError;
      if (!active) return;
      const restored: ActionsMap = {};
      setArchivedIds(new Set((rows ?? []).filter((row) => row.is_archived === true).map((row) => String(row.feedback_id))));
      setArchiveExpiries(Object.fromEntries((rows ?? []).filter((row) => row.archive_expires_at).map((row) => [String(row.feedback_id), String(row.archive_expires_at)])));
      for (const row of rows ?? []) restored[String(row.feedback_id)] = { ...(row.assigned_team ? { team: row.assigned_team as FeedbackActionState['team'] } : {}), ...(row.ticket_reference ? { ticket: row.ticket_reference } : {}), escalated: row.is_escalated, roadmap: row.is_roadmap, resolved: row.is_resolved };
      for (const draft of manualDrafts ?? []) {
        const feedbackId = String(draft.feedback_id);
        restored[feedbackId] = { ...restored[feedbackId], replied: true };
      }
      onActionsChange(() => restored);
      setLoadError(null);
    })().catch((error: unknown) => {
      if (!active) return;
      console.error('[ClarithmIA Inbox] Could not load workspace state:', error);
      setLoadError(error instanceof Error ? error.message : 'Não foi possível carregar o estado do Inbox.');
    });
    return () => { active = false; };
  }, [organizationId, onActionsChange, t.language]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFeedbacks(0, false, debouncedSearchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [loadFeedbacks, debouncedSearchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Search, period, sentiment and integration filters are applied by the API before pagination.
  // Only the archived/active view remains local because its state lives in inbox_feedback_state.
  const filtered = useMemo(
    () => feedbacks
      .map((fb, originalIndex) => ({ fb, originalIndex }))
      .filter(({ fb }) => showArchived ? archivedIds.has(String(fb.id)) : !archivedIds.has(String(fb.id))),
    [feedbacks, archivedIds, showArchived],
  );

  const sentimentOptions: { id: FeedbackSentiment | 'all'; label: string }[] = [
    { id: 'all', label: t.inbox.filterAll },
    { id: 'positive', label: t.inbox.sentimentPositive },
    { id: 'neutral', label: t.inbox.sentimentNeutral },
    { id: 'negative', label: t.inbox.sentimentNegative },
    { id: 'mixed', label: t.inbox.sentimentMixed },
  ];

  const channelLabels: Record<string, string> = {
    appstore: t.inbox.channelAppStore,
    x: t.inbox.channelX,
    support: t.inbox.channelSupport,
    zendesk: t.inbox.channelSupport,
    youtube: 'YouTube',
    instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', linkedin: 'LinkedIn',
    playstore: 'Google Play', webhook: 'Webhook',
  };
  const discoveredChannels = knownChannels;
  const channelOptions: InboxFilterOption[] = discoveredChannels.map((id) => ({
    id, label: channelLabels[id.toLowerCase()] ?? id.replace(/[-_]/g, ' ').replace(/\\b\\w/g, (letter) => letter.toUpperCase()),
    icon: <IntegrationMark provider={id} size={15} />,
  }));
  const toggleFilter = (setter: (updater: (previous: string[]) => string[]) => void, id: string) =>
    setter((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]);

  const closeDetail = useCallback(() => setSelected(null), []);

  async function toggleArchive(feedbackId: string, archived: boolean) {
    if (archivePending) return;
    setArchivePending(true);
    setArchiveError(null);
    const numericId = Number(feedbackId);
    if (!organizationId) {
      setArchiveError(t.language === 'PT' ? 'Workspace não identificado. Atualize a página e tente novamente.' : 'Workspace not identified. Refresh and try again.');
      setArchivePending(false);
      return;
    }
    if (!/^\d+$/.test(feedbackId) || !Number.isSafeInteger(numericId) || numericId <= 0) {
      setArchiveError(t.language === 'PT' ? 'Identificador do feedback inválido.' : 'Invalid feedback identifier.');
      setArchivePending(false);
      return;
    }
    const { data: archiveResult, error } = await supabase.rpc(archived ? 'unarchive_inbox_feedback' : 'archive_inbox_feedback', {
      p_organization_id: organizationId, p_feedback_id: numericId,
    });
    if (error) {
      console.error('[ClarithmIA Inbox] Archive RPC failed:', { code: error.code, message: error.message, details: error.details, hint: error.hint, organizationId, feedbackId });
      const message = error.code === '42501'
        ? (t.language === 'PT' ? 'Seu perfil precisa ter permissão de Editor para arquivar feedbacks.' : 'Your role needs Editor permission to archive feedback.')
        : error.code === '28000'
          ? (t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.')
          : error.code === 'P0002'
            ? (t.language === 'PT' ? 'Feedback não encontrado neste Workspace ou já não está arquivado.' : 'Feedback not found in this Workspace or is no longer archived.')
            : (t.language === 'PT' ? 'Falha ao arquivar: ' : 'Archive failed: ') + error.message;
      setArchiveError(message);
      setArchivePending(false);
      return;
    }
    setArchivedIds((previous) => { const next = new Set(previous); if (archived) next.delete(feedbackId); else next.add(feedbackId); return next; });
    if (!archived && archiveResult && typeof archiveResult === 'object' && 'expires_at' in archiveResult && typeof archiveResult.expires_at === 'string') {
      setArchiveExpiries((previous) => ({ ...previous, [feedbackId]: archiveResult.expires_at as string }));
    }
    setSelected(null);
    setArchiveError(null);
    setArchivePending(false);
  }

  function toggleBulkSelection(id: string) {
    setBulkSelected((previous) => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  async function archiveSelected() {
    if (!organizationId || bulkBusy || bulkSelected.size === 0) return;
    setBulkBusy(true);
    const succeeded: string[] = [];
    for (const id of bulkSelected) {
      if (!/^\\d+$/.test(id)) continue;
      const { error } = await supabase.rpc('archive_inbox_feedback', { p_organization_id: organizationId, p_feedback_id: Number(id) });
      if (!error) succeeded.push(id);
    }
    if (succeeded.length) { setArchivedIds((previous) => new Set([...previous, ...succeeded])); setBulkSelected((previous) => { const next = new Set(previous); succeeded.forEach((id) => next.delete(id)); return next; }); }
    if (succeeded.length !== bulkSelected.size) setLoadError(t.language === 'PT' ? 'Alguns feedbacks não puderam ser arquivados. Verifique permissões e tente novamente.' : 'Some feedbacks could not be archived. Check permissions and retry.');
    setBulkBusy(false);
  }
  const selectedPos = selected === null ? -1 : filtered.findIndex((entry) => entry.originalIndex === selected);
  const prevEntry = selectedPos > 0 ? filtered[selectedPos - 1] : null;
  const nextEntry = selectedPos >= 0 && selectedPos < filtered.length - 1 ? filtered[selectedPos + 1] : null;
  const selectedItem = selected !== null ? feedbacks[selected] : null;

  async function patchActions(feedbackId: string, patch: Partial<FeedbackActionState>) {
    const current = actions[feedbackId] ?? {};
    const next = { ...current, ...patch };
    if (!organizationId || !/^\d+$/.test(feedbackId)) return;
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from('inbox_feedback_state').upsert({ organization_id: organizationId, feedback_id: Number(feedbackId), assigned_team: next.team ?? null, ticket_reference: next.ticket ?? null, is_escalated: next.escalated === true, is_roadmap: next.roadmap === true, is_resolved: next.resolved === true, resolved_at: next.resolved ? new Date().toISOString() : null, created_by: auth.user?.id ?? null, updated_by: auth.user?.id ?? null, updated_at: new Date().toISOString() }, { onConflict: 'organization_id,feedback_id' });
    if (error) { console.error('[ClarithmIA Inbox] Could not persist feedback state:', error.message); setLoadError(t.language === 'PT' ? 'Não foi possível salvar a ação do Inbox. Tente novamente.' : 'Could not save the Inbox action. Please try again.'); return; }
    onActionsChange((prev) => ({ ...prev, [feedbackId]: next }));
    const changedFields = Object.keys(patch);
    await supabase.from('inbox_activity').insert({ organization_id: organizationId, feedback_id: Number(feedbackId), actor_id: auth.user?.id ?? null, event_type: 'state_updated', details: { fields: changedFields } });
  }

  return (
    <div className="inbox-view">
      <div className="inbox-header">
        <div>
          <p className="panel-kicker"><Icon name="inbox" size={13} /> {t.dashboard.workspace}</p>
          <h1 className="inbox-title">{t.inbox.title}</h1>
          <p className="inbox-subtitle">{t.inbox.subtitle}</p>
          <span className="inbox-count">{t.inbox.resultsCount(filtered.length)}</span>
        </div>
      </div>

      <div className="inbox-bulk-toolbar" role="region" aria-label={t.language === 'PT' ? 'Ações em lote' : 'Bulk actions'}>
        <span>{t.language === 'PT' ? `${bulkSelected.size} selecionados` : `${bulkSelected.size} selected`}</span>
        <button type="button" className="button button-secondary" disabled={bulkSelected.size === 0 || bulkBusy || showArchived} onClick={() => void archiveSelected()}>{bulkBusy ? (t.language === 'PT' ? 'Arquivando…' : 'Archiving…') : (t.language === 'PT' ? 'Arquivar selecionados' : 'Archive selected')}</button>
        <button type="button" className="button button-secondary" disabled={bulkSelected.size === 0 || bulkBusy} onClick={() => setBulkSelected(new Set())}>{t.language === 'PT' ? 'Limpar seleção' : 'Clear selection'}</button>
      </div>
      {showFilterPage ? (
        <section className="inbox-filter-page" aria-label={t.language === 'PT' ? 'Filtros de feedbacks' : 'Feedback filters'}>
          <header className="inbox-filter-page-header">
            <button type="button" className="button button-secondary" onClick={() => setShowFilterPage(false)}><Icon name="arrowLeft" size={15}/> {t.language === 'PT' ? 'Voltar à caixa de entrada' : 'Back to inbox'}</button>
            <h2>{t.language === 'PT' ? 'Filtros de feedbacks' : 'Feedback filters'}</h2>
            <p>{t.language === 'PT' ? 'Escolha uma ou várias opções em cada grupo. As opções do mesmo grupo são combinadas; grupos diferentes refinam juntos a pesquisa.' : 'Choose one or more options in each group. Options within a group are combined; different groups narrow the results together.'}</p>
          </header>
          <div className="inbox-multi-filter-grid">
            <InboxMultiFilter label={t.inbox.filterChannel} options={channelOptions} selected={channelFilter} onToggle={(id) => toggleFilter(setChannelFilter,id)} />
            <InboxMultiFilter label={t.inbox.filterUrgency} options={[{id:'high',label:t.inbox.urgencyHigh},{id:'medium',label:t.inbox.urgencyMedium},{id:'low',label:t.inbox.urgencyLow}]} selected={urgencyFilter} onToggle={(id) => toggleFilter(setUrgencyFilter,id)} />
            <InboxMultiFilter label={t.inbox.filterCategory} options={knownCategories.map((id) => ({id,label:id}))} selected={categoryFilter} onToggle={(id) => toggleFilter(setCategoryFilter,id)} />
            <InboxMultiFilter label={t.language === 'PT' ? 'Intenção' : 'Intent'} options={[{id:'complaint',label:t.language === 'PT'?'Crítica':'Complaint'},{id:'question',label:t.language === 'PT'?'Pergunta':'Question'},{id:'praise',label:t.language === 'PT'?'Elogio':'Praise'},{id:'feature_request',label:t.language === 'PT'?'Solicitação de funcionalidade':'Feature request'},{id:'cancellation',label:t.language === 'PT'?'Cancelamento':'Cancellation'},{id:'other',label:t.language === 'PT'?'Outro':'Other'}]} selected={intentFilter} onToggle={(id) => toggleFilter(setIntentFilter,id)} />
            <InboxMultiFilter label={t.language === 'PT'?'Status':'Status'} options={[{id:'open',label:t.language === 'PT'?'Aberto':'Open'},{id:'resolved',label:t.language === 'PT'?'Resolvido':'Resolved'}]} selected={statusFilter} onToggle={(id) => toggleFilter(setStatusFilter,id)} />
            <InboxMultiFilter label={t.language === 'PT'?'Equipe':'Team'} options={[{id:'product',label:t.language === 'PT'?'Produto':'Product'},{id:'engineering',label:t.language === 'PT'?'Engenharia':'Engineering'},{id:'support',label:t.language === 'PT'?'Suporte':'Support'},{id:'design',label:'Design'}]} selected={teamFilter} onToggle={(id) => toggleFilter(setTeamFilter,id)} />
            <InboxMultiFilter label={t.language === 'PT'?'Período':'Period'} options={[{id:'7',label:t.language === 'PT'?'Últimos 7 dias':'Last 7 days'},{id:'30',label:t.language === 'PT'?'Últimos 30 dias':'Last 30 days'},{id:'90',label:t.language === 'PT'?'Últimos 90 dias':'Last 90 days'}]} selected={periodFilter} onToggle={(id) => toggleFilter(setPeriodFilter,id)} />
            <InboxMultiFilter label={t.inbox.filterSentiment} options={sentimentOptions.filter((option) => option.id !== 'all').map((option) => ({id:option.id,label:option.label,icon:<Icon name={SENTIMENT_ICONS[option.id as FeedbackSentiment]} size={13}/>}))} selected={sentimentFilter} onToggle={(id) => toggleFilter(setSentimentFilter,id)} />
            <InboxMultiFilter label={t.language === 'PT'?'Ações':'Actions'} options={[{id:'ticket',label:t.language === 'PT'?'Com ticket':'Ticket created'},{id:'reply_saved',label:t.language === 'PT'?'Resposta salva':'Reply saved'},{id:'resolved',label:t.language === 'PT'?'Resolvidos':'Resolved'},{id:'escalated',label:t.language === 'PT'?'Escalados':'Escalated'},{id:'assigned',label:t.language === 'PT'?'Atribuídos a uma equipe':'Assigned to a team'},{id:'roadmap',label:t.language === 'PT'?'No roadmap':'On roadmap'}]} selected={actionFilter} onToggle={(id) => toggleFilter(setActionFilter,id)} />
          </div>
          <div className="inbox-filter-page-actions">
            <button type="button" className="button button-secondary" onClick={() => { setSentimentFilter([]); setUrgencyFilter([]); setCategoryFilter([]); setIntentFilter([]); setStatusFilter([]); setTeamFilter([]); setChannelFilter([]); setPeriodFilter([]); setActionFilter([]); }}>{t.language === 'PT'?'Limpar filtros':'Clear filters'}</button>
            <button type="button" className="button button-primary" onClick={() => setShowFilterPage(false)}>{t.language === 'PT'?'Aplicar filtros':'Apply filters'}</button>
          </div>
        </section>
      ) : (
        <div className="inbox-filters">
          <div className="filter-group inbox-archive-filter">
            <span className="filter-label"><Icon name="inbox" size={12} /> {t.language === 'PT' ? 'Visualização' : 'View'}</span>
            <button type="button" className={`inbox-archive-toggle ${showArchived ? 'active' : ''}`} aria-pressed={showArchived} onClick={() => setShowArchived((value) => !value)}>
              <Icon name="inbox" size={13} /> {showArchived ? (t.language === 'PT' ? 'Voltar ao Inbox' : 'Back to Inbox') : (t.language === 'PT' ? 'Arquivados' : 'Archived')}
            </button>
          </div>
          <button type="button" className="inbox-open-filter-page" onClick={() => setShowFilterPage(true)}>
            <Icon name="sliders" size={18}/><span>{t.language === 'PT'?'Filtros de feedbacks':'Feedback filters'}</span>
            <small>{[sentimentFilter,urgencyFilter,categoryFilter,intentFilter,statusFilter,teamFilter,channelFilter,periodFilter,actionFilter].reduce((sum,values)=>sum+values.length,0)} {t.language === 'PT'?'seleções':'selected'}</small>
            <Icon name="chevronRight" size={17}/>
          </button>
          <label className="inbox-search">
            <Icon name="search" size={15} />
            <input ref={searchInputRef} type="text" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder={t.language === 'PT' ? 'Pesquisar feedback, autor ou integração…' : 'Search feedback, author or integration…'} aria-label={t.language === 'PT' ? 'Pesquisar feedbacks' : 'Search feedback'} />
            {searchQuery && <button type="button" onClick={() => setSearchQuery('')} aria-label={t.language === 'PT' ? 'Limpar pesquisa' : 'Clear search'}><Icon name="x" size={13} /></button>}
          </label>
        </div>
      )}

      {loadError && <div className="inbox-empty" role="alert"><p>{loadError}</p><button className="button button-secondary" onClick={() => void loadFeedbacks(0, false, debouncedSearchQuery)}>Tentar novamente</button></div>}
      {loading ? <div className="inbox-empty" role="status"><p>Carregando feedbacks reais…</p></div> : filtered.length === 0 && !loadError ? (
        <div className="inbox-empty"><Icon name="inbox" size={32} /><p>{t.inbox.noResults}</p></div>
      ) : (
        <div className="feedback-list">
          {filtered.map(({ fb, originalIndex }) => {
            const state = actions[String(fb.id)] ?? {};
            return (
              <article
                className={`feedback-card clickable ${state.resolved ? 'resolved' : ''}`}
                key={fb.id ?? originalIndex}
                role="button"
                tabIndex={0}
                onClick={() => setSelected(originalIndex)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelected(originalIndex);
                  }
                }}
              >
                <label className="inbox-bulk-select" onClick={(event) => event.stopPropagation()}>
                  <input type="checkbox" checked={bulkSelected.has(String(fb.id))} onChange={() => toggleBulkSelection(String(fb.id))} aria-label={t.language === 'PT' ? `Selecionar feedback de ${fb.author}` : `Select feedback from ${fb.author}`} />
                </label>
                <div className="feedback-main">
                  <div className="feedback-avatar">{initials(fb.author)}</div>
                  <div className="feedback-body">
                    <div className="feedback-meta">
                      <strong>{fb.author}</strong>

                      <span className="feedback-handle">{fb.handle}</span>
                      <span className={`feedback-channel ${fb.source}`}><IntegrationMark provider={fb.source || fb.channel} size={12} /> {(fb.source ? channelLabels[fb.source] : undefined) ?? channelLabels[fb.channel] ?? fb.source}</span>
                      <span className="feedback-time">{fb.time}</span>
                    </div>
                    <p className="feedback-text">{fb.text}</p>
                    <div className="feedback-tags">
                      <span className="ai-label">{t.inbox.aiTags}</span>
                      <span className={`tag-sentiment ${fb.sentiment}`}><Icon name={SENTIMENT_ICONS[fb.sentiment]} size={10} /> {fb.sentiment === 'positive' ? t.inbox.sentimentPositive : fb.sentiment === 'neutral' ? t.inbox.sentimentNeutral : fb.sentiment === 'mixed' ? t.inbox.sentimentMixed : t.inbox.sentimentNegative}</span>
                      <span className="tag-category">{t.inbox.labelCategory}: {fb.category}</span>
                      <span className={`tag-urgency ${fb.urgency}`}>{t.inbox.labelUrgency}: {fb.urgency === 'high' ? t.inbox.urgencyHigh : fb.urgency === 'medium' ? t.inbox.urgencyMedium : t.inbox.urgencyLow}</span>
                      {state.ticket && <span className="tag-action"><Icon name="ticket" size={10} /> {state.ticket}</span>}
                      {state.team && <span className="tag-action"><Icon name="userPlus" size={10} /> {t.feedbackDetail.teams[state.team]}</span>}
                      {state.escalated && <span className="tag-action"><Icon name="alert" size={10} /> {t.feedbackDetail.status.escalated}</span>}
                      {state.resolved && <span className="tag-action done"><Icon name="checkCircle" size={10} /> {t.feedbackDetail.status.resolved}</span>}
                    </div>
                  </div>
                  <span className="feedback-open" aria-hidden="true"><Icon name="chevronRight" size={18} /></span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {nextOffset !== null && !loading && <div className="inbox-load-more"><button className="button button-secondary" disabled={loadingMore} onClick={() => void loadFeedbacks(nextOffset, true, debouncedSearchQuery)}>{loadingMore ? 'Carregando…' : 'Carregar mais'}</button></div>}
      {selectedItem && selected !== null && selectedPos >= 0 && (
        <FeedbackDetailModal
          key={selected}
          t={t}
          item={selectedItem}
          organizationId={organizationId}
          position={selectedPos + 1}
          total={filtered.length}
          actions={selectedItem.id ? actions[selectedItem.id] ?? {} : {}}
          isArchived={selectedItem.id ? archivedIds.has(selectedItem.id) : false}
          archiveExpiresAt={selectedItem.id ? archiveExpiries[selectedItem.id] ?? null : null}
          archiveError={archiveError}
          archivePending={archivePending}
          onArchive={() => { if (selectedItem.id) void toggleArchive(selectedItem.id, archivedIds.has(selectedItem.id)); }}
          onChange={(patch) => { if (selectedItem.id) void patchActions(selectedItem.id, patch); }}
          onClose={closeDetail}
          onPrev={prevEntry ? () => setSelected(prevEntry.originalIndex) : null}
          onNext={nextEntry ? () => setSelected(nextEntry.originalIndex) : null}
        />
      )}
    </div>
  );
}

export default InboxView;
