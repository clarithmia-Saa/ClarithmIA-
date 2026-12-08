import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Translation } from '@/i18n';
import { Icon } from '@/components/icons';
import { PLATFORM_ICONS } from '@/components/platforms';
import { getAuthToken, supabase } from '@/lib/supabase';

type Role = 'user' | 'ai';
type BlockKind = 'heading' | 'topic' | 'note' | 'actions';
type NavTarget = 'inbox' | 'main' | 'sources' | 'reports' | 'settings' | 'billing';
type ActionItem = { label: string; target: NavTarget };

type Block = {
  kind: BlockKind;
  text: string;
  meta?: string;
  items?: readonly string[];
  actions?: readonly ActionItem[];
};

type ChatArtifact = { id: string; title: string; format: 'csv' | 'xlsx' | 'pdf' | 'pptx'; summary?: string | null };
type Message = {
  id: number;
  role: Role;
  blocks?: readonly Block[];
  text?: string;
  artifact?: ChatArtifact;
};

type PromptId = 'criticalBugs' | 'xRequests' | 'priorityReport';
type ChatMode = 'analytical' | 'build';

function actionBlock(t: Translation, targets: readonly NavTarget[]): Block {
  return { kind: 'actions', text: '', actions: targets.map((target) => ({ label: t.aichat.actionLabels[target], target })) };
}

function buildNavResponse(t: Translation, target: NavTarget): readonly Block[] {
  return [{ kind: 'note', text: t.aichat.nav[target] }, actionBlock(t, [target])];
}

type Intent =
  | { kind: 'prompt'; id: PromptId }
  | { kind: 'metrics' }
  | { kind: 'nav'; target: NavTarget }
  | null;

// Only short messages beginning with an explicit command may trigger UI navigation.
const NAV_COMMAND = /^(?:(?:please|por favor)\s+)?(?:open|go to|go|take me to|navigate to|show me|view|see|abrir|abra|abre|ir para|v[aá] para|me leve|mostre|mostrar|ver)\b/i;
const NAV_TARGETS: { target: NavTarget; pattern: RegExp }[] = [
  { target: 'billing', pattern: /billing|\bplans?\b|subscription|invoice|upgrade|assinatura|\bplanos?\b|cobran|fatura/ },
  { target: 'settings', pattern: /workspace|\bteam\b|members?|settings|invite|equipe|membros|configura|convid/ },
  { target: 'sources', pattern: /sources?|integrations?|connect|\bfontes?\b|integra|conectar/ },
  { target: 'reports', pattern: /reports?|relat[oó]rios?/ },
  { target: 'main', pattern: /dashboard|painel/ },
  { target: 'inbox', pattern: /inbox|caixa de entrada|feedbacks?/ },
];

function resolveIntent(input: string, t: Translation): Intent {
  const lower = input.toLowerCase().trim();
  const words = lower.split(/\s+/).filter(Boolean);
  // Analytical prompts and numbered datasets always go to /api/ai, even if they mention UI areas.
  const wantsNav = words.length <= 12 && NAV_COMMAND.test(lower);
  if (wantsNav) {
    for (const { target, pattern } of NAV_TARGETS) {
      if (!pattern.test(lower)) continue;
      if (target === 'inbox' && /bug|cr[ií]tic|crash|request|pedid|top\b/.test(lower)) continue;
      return { kind: 'nav', target };
    }
  }
  const labels: Record<PromptId, string> = {
    criticalBugs: t.aichat.prompts.criticalBugs,
    xRequests: t.aichat.prompts.xRequests,
    priorityReport: t.aichat.prompts.priorityReport,
  };
  for (const id of Object.keys(labels) as PromptId[]) {
    if (lower.includes(labels[id].toLowerCase().split(' ').slice(0, 2).join(' '))) return { kind: 'prompt', id };
  }
  if (/bug|cr[ií]tic|erro|error|falha|crash/.test(lower)) return { kind: 'prompt', id: 'criticalBugs' };
  if (/relat|report|priorid|priorit|executiv|engenharia|engineering/.test(lower)) return { kind: 'prompt', id: 'priorityReport' };
  if (/metric|m[eé]trica|kpi|satisf|summary|resumo|snapshot|numbers|n[uú]meros|quantos|how many|overview|vis[aã]o geral/.test(lower)) return { kind: 'metrics' };
  if (/feedback|usu[aá]rio|user|pedid|request|pedem|asking|feature|recurso/.test(lower)) return { kind: 'prompt', id: 'xRequests' };
  return null;
}


const ChatYouTubeIcon = PLATFORM_ICONS.youtube;
const ChatZendeskIcon = PLATFORM_ICONS.support;
const ChatPlayStoreIcon = PLATFORM_ICONS.playstore;

function AIChatView({ t, storageKey, organizationId, onNavigate, onConnectIntegration }: { t: Translation; storageKey: string | null; organizationId: string | null; onNavigate: (target: string) => void; onConnectIntegration: () => void }) {
  const [restoredChat] = useState(() => {
    if (!storageKey) return null;
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (!saved) return null;
      const parsed = JSON.parse(saved) as { conversationId?: string; messages?: Message[]; input?: string; mode?: ChatMode; requestedFormat?: 'csv' | 'xlsx' | 'pdf' | 'pptx' | null };
      return {
        conversationId: typeof parsed.conversationId === 'string' && parsed.conversationId.length <= 120 ? parsed.conversationId : crypto.randomUUID(),
        messages: Array.isArray(parsed.messages) ? parsed.messages.filter((item) => item && typeof item.id === 'number' && (item.role === 'user' || item.role === 'ai')) : [],
        input: typeof parsed.input === 'string' ? parsed.input : '',
        mode: parsed.mode === 'analytical' || parsed.mode === 'build' ? parsed.mode : 'analytical',
        requestedFormat: parsed.requestedFormat === null || parsed.requestedFormat === 'csv' || parsed.requestedFormat === 'xlsx' || parsed.requestedFormat === 'pdf' || parsed.requestedFormat === 'pptx' ? parsed.requestedFormat : null,
      };
    } catch { return null; }
  });
  const [conversationId, setConversationId] = useState<string>(restoredChat?.conversationId ?? crypto.randomUUID());
  const [messages, setMessages] = useState<Message[]>(restoredChat?.messages ?? []);
  const [input, setInput] = useState(restoredChat?.input ?? '');
  const [animatedPlaceholder, setAnimatedPlaceholder] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [mode, setMode] = useState<ChatMode>(restoredChat?.mode ?? 'analytical');
  const [modeOpen, setModeOpen] = useState(false);
  const [formatOpen, setFormatOpen] = useState(false);
  const [requestedFormat, setRequestedFormat] = useState<'csv' | 'xlsx' | 'pdf' | 'pptx' | null>(restoredChat?.requestedFormat ?? null);
  const [downloadingArtifact, setDownloadingArtifact] = useState<string | null>(null);
  const [workspaceInitials, setWorkspaceInitials] = useState('WS');
  const [chatRestored] = useState(true);
  const messagesRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const modeRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  useEffect(() => {
    let active = true;
    if (!storageKey) return;
    idRef.current = Math.max(0, ...((restoredChat?.messages ?? []).map((item) => Number(item?.id) || 0)));
    if (organizationId) {
      void supabase.from('organizations').select('name').eq('id', organizationId).maybeSingle().then(({ data }) => {
        const initials = String(data?.name || '').trim().split(/\\s+/).filter(Boolean).slice(0, 2).map((part: string) => part[0]).join('').toUpperCase();
        if (active && initials) setWorkspaceInitials(initials);
      });
    }
    return () => { active = false; };
  }, [storageKey, organizationId]);

  useEffect(() => {
    if (!storageKey || !chatRestored) return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({
        conversationId, messages, input, mode, requestedFormat, savedAt: Date.now(),
      }));
    } catch { /* Session storage can be unavailable or full; keep the live chat usable. */ }
  }, [storageKey, chatRestored, conversationId, messages, input, mode, requestedFormat]);

  function resetConversation() {
    setConversationId(crypto.randomUUID());
    setMessages([]);
    setInput('');
    setRequestedFormat(null);
    setThinking(false);
    idRef.current = 0;
    if (storageKey) {
      try { sessionStorage.removeItem(storageKey); } catch { /* Ignore unavailable storage. */ }
    }
  }

  // Rotating visual prompt ideas: type, pause, erase, then advance.
  useEffect(() => {
    if (messages.length > 0 || thinking || input.length > 0 || inputFocused) {
      setAnimatedPlaceholder('');
      return;
    }

    const prompts = t.language === 'PT'
      ? [
          'Quais feedbacks merecem atenção primeiro?',
          'Encontre padrões nos comentários recentes...',
          'Resuma os principais problemas dos usuários.',
          'O que os clientes estão pedindo?',
          'Quais melhorias podem gerar mais impacto?',
        ]
      : [
          'Which feedback deserves attention first?',
          'Find patterns in recent comments...',
          'Summarize the main user pain points.',
          'What are customers asking for?',
          'Which improvements could have the biggest impact?',
        ];

    let promptIndex = 0;
    let characterIndex = 0;
    let deleting = false;
    let timeout: ReturnType<typeof setTimeout>;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const current = prompts[promptIndex];
      if (!deleting) {
        characterIndex += 1;
        setAnimatedPlaceholder(current.slice(0, characterIndex));
        if (characterIndex >= current.length) {
          deleting = true;
          timeout = setTimeout(tick, 1550);
          return;
        }
        timeout = setTimeout(tick, 48);
      } else {
        characterIndex = Math.max(0, characterIndex - 1);
        setAnimatedPlaceholder(current.slice(0, characterIndex));
        if (characterIndex === 0) {
          deleting = false;
          promptIndex = (promptIndex + 1) % prompts.length;
          timeout = setTimeout(tick, 380);
          return;
        }
        timeout = setTimeout(tick, 24);
      }
    };

    timeout = setTimeout(tick, 650);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [messages.length, thinking, input, inputFocused, t.language]);

  // One layout owner for the mobile chat: measure the bottom navigation and
  // follow the visual viewport while the native keyboard is open.
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.dashboard-shell:has(.ai-view)');
    const nav = document.querySelector<HTMLElement>('.mn-bar');
    if (!shell) return;

    const viewport = window.visualViewport;
    const update = () => {
      const keyboardOpen = Boolean(viewport && window.innerHeight - viewport.height > 120);
      shell.classList.toggle('chat-keyboard-open', keyboardOpen);
      if (keyboardOpen && viewport) {
        shell.style.setProperty('--chat-viewport-height', `${Math.max(0, viewport.height)}px`);
        shell.style.setProperty('--chat-viewport-top', `${Math.max(0, viewport.offsetTop)}px`);
      } else {
        shell.style.removeProperty('--chat-viewport-height');
        shell.style.removeProperty('--chat-viewport-top');
      }
    };
    const measureNav = () => {
      if (nav) shell.style.setProperty('--chat-mobile-nav-height', `${Math.ceil(nav.getBoundingClientRect().height)}px`);
    };

    update();
    measureNav();
    const navObserver = nav && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureNav) : null;
    if (nav) navObserver?.observe(nav);
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);

    return () => {
      navObserver?.disconnect();
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      shell.style.removeProperty('--chat-viewport-height');
      shell.style.removeProperty('--chat-viewport-top');
      shell.style.removeProperty('--chat-mobile-nav-height');
      shell.classList.remove('chat-keyboard-open');
    };
  }, []);

  useEffect(() => {
    if (messages.length === 0 && !thinking) return;
    const container = messagesRef.current;
    if (container) container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
  }, [messages, thinking]);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    if (!modeOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (modeRef.current && !modeRef.current.contains(e.target as Node)) setModeOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [modeOpen]);

  function submit() {
    const val = input.trim();
    if (!val || thinking) return;
    send(val);
  }

  async function send(prompt: string) {
    const intent = requestedFormat ? null : resolveIntent(prompt, t);
    const formatForRequest = requestedFormat;
    setRequestedFormat(null);
    setFormatOpen(false);
    idRef.current += 1;
    const userMsg: Message = { id: idRef.current, role: 'user', text: prompt };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setThinking(true);

    try {
      if (intent?.kind === 'nav') {
        idRef.current += 1;
        setMessages((prev) => [...prev, { id: idRef.current, role: 'ai', blocks: buildNavResponse(t, intent.target) }]);
        return;
      }

      const token = await getAuthToken();
      if (!token) throw new Error(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) throw new Error(t.language === 'PT' ? 'Não foi possível validar sua sessão.' : 'Could not validate your session.');
      const membershipQuery = supabase
        .from('organization_members').select('organization_id').eq('user_id', auth.user.id);
      // Use the workspace selected by the application. A user may belong to
      // several organizations; requiring exactly one membership breaks chat
      // for legitimate multi-tenant users and can ignore the active workspace.
      const membershipResult = organizationId
        ? await membershipQuery.eq('organization_id', organizationId)
        : await membershipQuery;
      const memberships = membershipResult.data;
      if (membershipResult.error || !memberships || memberships.length !== 1) {
        throw new Error(t.language === 'PT' ? 'Não foi possível validar seu acesso a este Workspace.' : 'Could not validate your access to this workspace.');
      }
      const activeOrganizationId = memberships[0].organization_id;
      const { data: workspace } = await supabase.from('organizations').select('name').eq('id', activeOrganizationId).maybeSingle();
      const initials = String(workspace?.name || 'Workspace').trim().split(/\\s+/).filter(Boolean).slice(0, 2).map((part: string) => part[0]).join('').toUpperCase();
      setWorkspaceInitials(initials || 'WS');
      const conversationHistory = messages.slice(-8).flatMap((item) => {
        const text = typeof item.text === 'string' ? item.text.trim() : '';
        return text ? [{ role: item.role, content: text.slice(0, 1200) }] : [];
      });
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'x-organization-id': activeOrganizationId, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'chat', message: prompt, history: conversationHistory, ...(formatForRequest ? { requestedFormat: formatForRequest } : {}) }),
        cache: 'no-store',
      });
      const payload = await response.json() as { answer?: string; evidenceScope?: string; evidenceCount?: number; evidenceMeta?: { totalFeedbackCount?: number | null; sampleIsComplete?: boolean; sampleDateRange?: { oldest: string; newest: string } | null }; artifact?: { format: 'csv' | 'xlsx' | 'pdf' | 'pptx'; title: string; summary?: string; document: unknown }; error?: { message?: string } };
      if (!response.ok || typeof payload.answer !== 'string') {
        throw new Error(payload.error?.message || (t.language === 'PT' ? 'Não foi possível obter uma resposta da IA.' : 'The AI could not complete your request.'));
      }
      let artifact: ChatArtifact | undefined;
      let artifactSaveWarning = '';
      if (payload.artifact) {
        const artifactResponse = await fetch('/api/ai/artifacts?format=' + encodeURIComponent(payload.artifact.format), {
          method: 'POST', headers: { authorization: 'Bearer ' + token, 'x-organization-id': activeOrganizationId, 'content-type': 'application/json' },
          body: JSON.stringify({ title: payload.artifact.title, summary: payload.artifact.summary, source: 'chat', locale: t.language === 'PT' ? 'pt-BR' : 'en-US', conversationId, document: payload.artifact.document, snapshot: { evidenceScope: payload.evidenceScope ?? 'none', evidenceCount: payload.evidenceCount ?? 0, ...(payload.evidenceMeta ? { evidenceMeta: payload.evidenceMeta } : {}) } }), cache: 'no-store',
        });
        const artifactPayload = await artifactResponse.json() as { artifact?: { id: string; title: string; format: 'csv' | 'xlsx' | 'pdf' | 'pptx'; summary?: string | null }; error?: { message?: string } };
        if (!artifactResponse.ok || !artifactPayload.artifact?.id) {
          artifactSaveWarning = artifactPayload.error?.message || (t.language === 'PT' ? 'A resposta foi gerada, mas não foi possível salvar o arquivo na biblioteca.' : 'The answer was generated, but the file could not be saved to the library.');
        } else {
          artifact = artifactPayload.artifact;
        }
      }
      idRef.current += 1;
      const answerId = idRef.current;
      const completeAnswer = artifactSaveWarning ? payload.answer + '\\n\\n**' + (t.language === 'PT' ? 'Arquivo não salvo' : 'File not saved') + ':** ' + artifactSaveWarning : payload.answer;
      setMessages((prev) => [...prev, { id: answerId, role: 'ai', text: '', ...(artifact ? { artifact } : {}) }]);
      await new Promise<void>((resolve) => {
        let cursor = 0;
        const chunkSize = 5;
        const timer = window.setInterval(() => {
          cursor = Math.min(completeAnswer.length, cursor + chunkSize);
          const visibleText = completeAnswer.slice(0, cursor);
          setMessages((prev) => prev.map((item) => item.id === answerId ? { ...item, text: visibleText } : item));
          if (cursor >= completeAnswer.length) {
            window.clearInterval(timer);
            resolve();
          }
        }, 18);
      });
    } catch (error) {
      idRef.current += 1;
      setMessages((prev) => [...prev, { id: idRef.current, role: 'ai', text: error instanceof Error ? error.message : 'AI request failed.' }]);
    } finally {
      setThinking(false);
    }
  }

  async function downloadArtifact(artifact: ChatArtifact) {
    if (downloadingArtifact) return;
    setDownloadingArtifact(artifact.id);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error(t.language === 'PT' ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error('AUTH_REQUIRED');
      const membershipQuery = supabase.from('organization_members').select('organization_id').eq('user_id', auth.user.id);
      const membershipResult = organizationId
        ? await membershipQuery.eq('organization_id', organizationId)
        : await membershipQuery;
      const memberships = membershipResult.data;
      if (membershipResult.error || !memberships || memberships.length !== 1) throw new Error('WORKSPACE_UNAVAILABLE');
      const activeOrganizationId = memberships[0].organization_id;
      const response = await fetch('/api/ai/artifacts?id=' + encodeURIComponent(artifact.id), { headers: { authorization: 'Bearer ' + token, 'x-organization-id': activeOrganizationId }, cache: 'no-store' });
      if (!response.ok) throw new Error(t.language === 'PT' ? 'Não foi possível baixar o arquivo.' : 'Could not download the file.');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl; anchor.download = artifact.title + '.' + artifact.format;
      anchor.style.display = 'none'; document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch (error) {
      idRef.current += 1;
      setMessages((prev) => [...prev, { id: idRef.current, role: 'ai', text: error instanceof Error ? error.message : 'Download failed.' }]);
    } finally { setDownloadingArtifact(null); }
  }

  const isEmpty = messages.length === 0;
  const modeLabel = mode === 'analytical' ? t.aichat.modeAnalytical : t.aichat.modeBuild;

  return (
    <div className="ai-view">
      <div className={`ai-brand-title ${isEmpty ? "is-visible" : "is-hidden"}`} aria-label="ClarithmIA">ClarithmIA</div>
      <div className={`ai-stage ${isEmpty ? 'is-empty' : ''}`}>
        {isEmpty ? (
          <div className="ai-empty-actions">
            <button type="button" className="ai-connect-integration" onClick={onConnectIntegration}>
              <span className="ai-connect-label">{t.language === 'PT' ? 'Conectar integração' : 'Connect Integration'}</span>
              <span className="ai-connect-divider" aria-hidden="true" />
              <span className="ai-connect-logos" aria-hidden="true">
                <span className="ai-connect-logo youtube"><ChatYouTubeIcon size={19} /></span>
                <span className="ai-connect-logo zendesk"><ChatZendeskIcon size={20} /></span>
                <span className="ai-connect-logo playstore"><ChatPlayStoreIcon size={21} /></span>
              </span>
              <Icon name="arrowRight" size={17} />
            </button>
          </div>
        ) : (
          <div className="aichat-messages" ref={messagesRef}>
            {messages.length > 0 && <div className="aichat-session-toolbar"><span>{t.language === 'PT' ? 'Conversa preservada nesta sessão' : 'Conversation saved for this session'}</span></div>}
            {messages.map((msg) => <MessageBubble key={msg.id} message={msg} onNavigate={onNavigate} onDownload={downloadArtifact} downloadingArtifact={downloadingArtifact} workspaceInitials={workspaceInitials} t={t} />)}
            {thinking && (
              <div className="aichat-message ai thinking">
                <div className="aichat-avatar clarithmia-mark" aria-label="ClarithmIA"><Icon name="sparkles" size={16} /></div>
                <div className="aichat-bubble">
                  <span className="aichat-typing"><i /><i /><i /></span>
                </div>
              </div>
            )}
          </div>
        )}

        <form
          className="ai-input"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={taRef}
            className="ai-textarea"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={messages.length > 0 || inputFocused ? '' : animatedPlaceholder}
            aria-label={t.aichat.placeholder}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
          />
          <div className="ai-footer">
            <div className="ai-format-picker">
              <button type="button" className={"ai-icon-btn " + (requestedFormat ? 'is-selected' : '')} aria-label={t.language === 'PT' ? 'Escolher formato de arquivo' : 'Choose file format'} aria-expanded={formatOpen} onClick={() => setFormatOpen((value) => !value)} disabled={thinking}>
                <Icon name="plus" size={20} />
              </button>
              {formatOpen && <div className="ai-format-menu" role="menu">
                <div className="ai-format-menu-title">{t.language === 'PT' ? 'Gerar arquivo' : 'Generate a file'}</div>
                {([{ id: 'pdf', label: 'PDF', detail: t.language === 'PT' ? 'Documento para leitura' : 'Reading document' }, { id: 'xlsx', label: 'Excel', detail: t.language === 'PT' ? 'Planilha editável' : 'Editable spreadsheet' }, { id: 'csv', label: 'CSV', detail: t.language === 'PT' ? 'Dados tabulares' : 'Tabular data' }, { id: 'pptx', label: 'PowerPoint', detail: t.language === 'PT' ? 'Apresentação editável' : 'Editable presentation' }] as const).map((option) => <button key={option.id} type="button" role="menuitemradio" aria-checked={requestedFormat === option.id} className={requestedFormat === option.id ? 'active' : ''} onClick={() => { setRequestedFormat(option.id); setFormatOpen(false); }}>
                  <span className="ai-format-type">{option.label}</span><span className="ai-format-detail">{option.detail}</span>{requestedFormat === option.id && <Icon name="check" size={15} />}
                </button>)}
                <p>{t.language === 'PT' ? 'A IA responde no chat e salva o arquivo nos arquivos do AI Studio.' : 'The AI replies in chat and saves the file in AI Studio files.'}</p>
              </div>}
            </div>
            {requestedFormat && <button type="button" className="ai-format-chip" onClick={() => setRequestedFormat(null)} aria-label={t.language === 'PT' ? 'Remover formato' : 'Remove format'}>{requestedFormat.toUpperCase()} <Icon name="x" size={12} /></button>}
            <div className="ai-footer-right">
              {messages.length > 0 && <button type="button" className="aichat-new-chat-btn" onClick={resetConversation}>{t.language === 'PT' ? 'Nova conversa' : 'New chat'}</button>}
              <div className="ai-mode" ref={modeRef}>
                <button
                  type="button"
                  className="ai-mode-btn"
                  aria-haspopup="menu"
                  aria-expanded={modeOpen}
                  onClick={() => setModeOpen((v) => !v)}
                >
                  {modeLabel}
                  <Icon name="chevronDown" size={14} />
                </button>
                {modeOpen && (
                  <div className="ai-mode-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className={mode === 'analytical' ? 'active' : ''}
                      onClick={() => { setMode('analytical'); setModeOpen(false); }}
                    >
                      <span className="ai-dot" />
                      {t.aichat.modeAnalytical}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={mode === 'build' ? 'active' : ''}
                      onClick={() => { setMode('build'); setModeOpen(false); }}
                    >
                      <span className="ai-dot build" />
                      {t.aichat.modeBuild}
                    </button>
                  </div>
                )}
              </div>
              <button type="submit" className="ai-send" disabled={!input.trim() || thinking} aria-label={t.aichat.send}>
                <Icon name="arrowUp" size={19} />
              </button>
            </div>
          </div>
        </form>
        <div ref={endRef} className="ai-end" />
      </div>
    </div>
  );
}

function ChatMarkdown({ text }: { text: string }) {
  const lines = text.trim().split(/\r?\n/);
  return <div className="aichat-markdown">{lines.map((line, index) => {
    const trimmed = line.trim();
    if (!trimmed) return <div className="aichat-markdown-space" key={index} />;
    const heading = trimmed.match(/^#{1,3}\s+(.+)$/);
    const bullet = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    const content = heading?.[1] ?? bullet?.[1] ?? trimmed;
    const parts: ReactNode[] = content.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean).map((part, partIndex) => {
      if (part.startsWith('**') && part.endsWith('**')) return <strong key={partIndex}>{part.slice(2, -2)}</strong>;
      if (part.startsWith('*') && part.endsWith('*')) return <em key={partIndex}>{part.slice(1, -1)}</em>;
      return <span key={partIndex}>{part}</span>;
    });
    if (heading) return <h3 className="aichat-block-heading" key={index}>{parts}</h3>;
    if (bullet) return <div className="aichat-markdown-bullet" key={index}>• {parts}</div>;
    return <p className="aichat-block-note" key={index}>{parts}</p>;
  })}</div>;
}

function MessageBubble({ message, onNavigate, onDownload, downloadingArtifact, workspaceInitials, t }: { message: Message; onNavigate: (target: string) => void; onDownload: (artifact: ChatArtifact) => void; downloadingArtifact: string | null; workspaceInitials: string; t: Translation }) {
  if (message.role === 'user') {
    return (
      <div className="aichat-message user">
        <div className="aichat-avatar user">{workspaceInitials}</div>
        <div className="aichat-bubble user">{message.text}</div>
      </div>
    );
  }
  return (
    <div className="aichat-message ai">
      <div className="aichat-avatar clarithmia-mark" aria-label="ClarithmIA"><Icon name="sparkles" size={16} /></div>
      <div className="aichat-bubble">
        {message.text ? <ChatMarkdown text={message.text} /> : message.blocks?.map((block, i) => <BlockView key={i} block={block} onNavigate={onNavigate} />)}
        {message.text && <div className="aichat-message-tools"><button type="button" onClick={() => void navigator.clipboard?.writeText(message.text || '')} title={t.language === 'PT' ? 'Copiar resposta' : 'Copy response'}><Icon name="copy" size={13} /> {t.language === 'PT' ? 'Copiar' : 'Copy'}</button></div>}
        {message.artifact && <div className="aichat-artifact-card"><div className="aichat-artifact-icon"><Icon name="fileText" size={19} /></div><div className="aichat-artifact-copy"><strong>{message.artifact.title}</strong><span>{message.artifact.format.toUpperCase()} · {message.artifact.summary || 'ClarithmIA'}</span></div><button type="button" onClick={() => void onDownload(message.artifact!)} disabled={downloadingArtifact === message.artifact.id}>{downloadingArtifact === message.artifact.id ? <Icon name="refresh" size={16} /> : <Icon name="arrowRight" size={16} />}{t.language === 'PT' ? 'Baixar' : 'Download'}</button></div>}
      </div>
    </div>
  );
}

function BlockView({ block, onNavigate }: { block: Block; onNavigate: (target: string) => void }) {
  switch (block.kind) {
    case 'heading':
      return <h3 className="aichat-block-heading">{block.text}</h3>;
    case 'note':
      return <p className="aichat-block-note">{block.text}</p>;
    case 'topic':
      return (
        <div className="aichat-block-topic">
          <div className="aichat-topic-head">
            <strong>{block.text}</strong>
            {block.meta && <span className="aichat-topic-meta">{block.meta}</span>}
          </div>
          {block.items && (
            <ul className="aichat-topic-list">
              {block.items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          )}
        </div>
      );
    case 'actions':
      return (
        <div className="aichat-actions">
          {block.actions?.map((action) => (
            <button key={action.target} type="button" className="aichat-action" onClick={() => onNavigate(action.target)}>
              {action.label}
              <Icon name="arrowRight" size={14} />
            </button>
          ))}
        </div>
      );
    default:
      return null;
  }
}

export default AIChatView;
