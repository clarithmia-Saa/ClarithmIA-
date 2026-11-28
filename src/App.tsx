import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import '@/metal-select.css';
import {
  ArrowRight,
  Plug,
  Bell,
  BrainCircuit,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Database,
  FileText,
  Globe2,
  Inbox,
  Instagram,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  Building2,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { getTranslation, type Language, type Translation } from '@/i18n';
const InboxView = lazy(() => import('@/components/InboxView'));
const SourcesView = lazy(() => import('@/components/SourcesView'));
const ReportsView = lazy(() => import('@/components/ReportsView'));
const AIChatView = lazy(() => import('@/components/AIChatView'));
const DashboardAnalytics = lazy(() => import('@/components/DashboardAnalytics'));
import ErrorBoundary from '@/components/ErrorBoundary';
import WorkspaceView, { WS_DEFAULTS, type Member, type WorkspaceSettings } from '@/components/WorkspaceView';
import SettingsCenter from '@/components/SettingsCenter';
import type { FeedbackActionState } from '@/components/FeedbackDetailModal';
import { MenuDrawer, MobileNav } from '@/components/AppNav';
import SignIn from '@/components/SignIn';
import LegalPage from '@/components/LegalPage';
import ResetPassword from '@/components/ResetPassword';
import SignUp, { type SignUpResult } from '@/components/SignUp';
import OnboardingWizard, { type OnboardingResult } from '@/components/OnboardingWizard';
import type { PendingPlan } from '@/components/BillingView';
const BillingView = lazy(() => import('@/components/BillingView'));
import PricingPage from '@/components/PricingPage';
import type { PlatformId } from '@/components/platforms';
import { getAuthToken } from '@/lib/supabase';
import MetalSelect from '@/components/MetalSelect';
import { PlanGrid, type Cycle, type PlanId } from '@/components/PlanGrid';
import { authRecovery, isSupabaseConfigured, supabase } from '@/lib/supabase';
import { canAccessProtected } from '@/lib/auth-recovery';

function userInitials(name?: string, email?: string): string {
  const text = (name && name.trim()) || email || 'User';
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return ((parts[0][0] ?? '') + (parts[parts.length - 1][0] ?? '')).toUpperCase();
}

function Brand({ compact = false, loading = false }: { compact?: boolean; loading?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''} ${loading ? 'brand-loading' : ''}`} aria-label="ClarithmIA">
      <img className="brand-logo" src={compact ? '/clarithmia-c.svg' : '/1792066275005.png'} alt="ClarithmIA" />
    </div>
  );
}

function LanguageSwitcher({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return <MetalSelect className="landing-language-select" ariaLabel={language === 'pt' ? 'Idioma' : 'Language'} value={language} onChange={(value) => onChange(value as Language)} options={[{ value: 'en', label: 'English' }, { value: 'pt', label: 'Português' }]} />;
}

function LandingPage({
  onEnter,
  onSignIn,
  onSubscribe,
  language,
  onLanguageChange,
  t,
}: {
  onEnter: () => void;
  onSignIn: () => void;
  onSubscribe: (plan: PlanId, cycle: Cycle) => void;
  language: Language;
  onLanguageChange: (language: Language) => void;
  t: Translation;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('pointerdown', closeOnOutside); document.removeEventListener('keydown', closeOnEscape); };
  }, [menuOpen]);
  const [planCycle, setPlanCycle] = useState<Cycle>('monthly');
  const [activeDemo, setActiveDemo] = useState<number | null>(null);
  const navItems: { label: string; href: string; action?: () => void }[] = [
    { label: t.nav.features, href: '#recursos' },
    { label: t.nav.method, href: '#como-funciona' },
    { label: t.nav.pricing, href: '#plans' },
    { label: t.nav.contact, href: 'mailto:clarithmia@gmail.com' },
  ];
  return (
    <div className="landing">
      <header className="site-header" ref={menuRef}>
        <a className="brand-link" href="#top">
          <Brand />
        </a>
        <nav id="landing-navigation" className={`site-nav ${menuOpen ? 'open' : ''}`} aria-label={language === 'pt' ? 'Navegação principal' : 'Main navigation'}>
          {navItems.map((item) => (
            <a
              href={item.href}
              key={item.href}
              onClick={(e) => {
                if (item.action) {
                  e.preventDefault();
                  item.action();
                } else if (item.href.startsWith('#')) {
                  e.preventDefault();
                  const targetId = decodeURIComponent(item.href.slice(1));
                  const target = document.getElementById(targetId);
                  if (target) {
                    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    const isMobileDocumentScroller = window.matchMedia('(max-width: 760px)').matches;
                    const scroller = isMobileDocumentScroller ? document.body : document.documentElement;
                    const currentTop = scroller.scrollTop || window.scrollY;
                    const destination = Math.max(0, currentTop + target.getBoundingClientRect().top - 88);
                    scroller.scrollTo({ top: destination, behavior: reduceMotion ? 'auto' : 'smooth' });
                    window.history.replaceState(null, '', item.href);
                  }
                }
                setMenuOpen(false);
              }}
            >
              {item.label}
            </a>
          ))}
          <div className="mobile-actions">
            <LanguageSwitcher language={language} onChange={onLanguageChange} />
            <button className="text-button" onClick={() => { setMenuOpen(false); onSignIn(); }}>
              {t.actions.signIn}
            </button>
            <button className="button button-primary" onClick={() => { setMenuOpen(false); onEnter(); }}>
              {t.actions.startNow} <ArrowRight size={16} />
            </button>
          </div>
        </nav>
        <div className="header-actions">
          <LanguageSwitcher language={language} onChange={onLanguageChange} />
          <button className="text-button" onClick={onSignIn}>
            {t.actions.signIn}
          </button>
          <button className="button button-primary small" onClick={onEnter}>
            {t.actions.startNow} <ArrowRight size={15} />
          </button>
        </div>
        <button
          className="menu-toggle"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menuOpen} aria-controls="landing-navigation" type="button"
        >
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-glow glow-one" />
          <div className="hero-glow glow-two" />
          <div className="hero-content">
            <div className="eyebrow">
              <span className="pulse-dot" /> {t.landing.eyebrow}
            </div>
            <h1>
              {t.landing.heroTitle}
              <br />
              <em>{t.landing.heroTitleAccent}</em>
            </h1>
            <p className="hero-subtitle">
              {t.landing.heroSubtitle}
              <strong>{t.landing.heroSubtitleStrong}</strong>
            </p>
            <div className="hero-actions">
              <button className="button button-primary hero-button" onClick={onEnter}>
                {t.actions.explorePlatform} <ArrowRight size={17} />
              </button>
              <a className="play-link" href="#como-funciona">
                <span className="play-icon">▶</span> {t.actions.seeHow}
              </a>
            </div>
            <div className="trusted">
              <span>{t.landing.trusted}</span>
              <div className="trust-logos">
                {t.landing.trustProducts.map((product) => (
                  <span key={product}>{product}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="orbit orbit-a" />
            <div className="orbit orbit-b" />
            <div className="signal-card signal-main">
              <div className="signal-header">
                <span className="live-dot" /> {t.landing.signalLive} <span>{t.landing.demoBadge}</span>
              </div>
              <div className="signal-wave">
                {Array.from({ length: 12 }, (_, index) => (
                  <span key={index} />
                ))}
              </div>
              <div className="signal-foot">
                <span>
                  {t.landing.demoMetric} <small>{t.landing.positiveSentiment}</small>
                </span>
                <span className="signal-period">{t.landing.demoLabel}</span>
              </div>
            </div>
            <div className="floating-card card-sentiment">
              <span className="mini-icon cyan">
                <SmileIcon />
              </span>
              <div>
                <small>{t.landing.overallSentiment}</small>
                <strong>
                  {t.landing.demoScore} <i>{t.landing.demoChange}</i>
                </strong>
              </div>
            </div>
            <div className="floating-card card-mention">
              <div className="avatar-stack">
                <span>AM</span>
                <span>RS</span>
                <span>JL</span>
              </div>
              <div>
                <strong>{t.landing.demoVolume}</strong>
                <small>{t.landing.newFeedback}</small>
              </div>
              <TrendingUp size={18} />
            </div>
          </div>
          <div className="scroll-cue">
            <span>{t.landing.scrollExplore}</span>
            <div />
          </div>
        </section>

        <section className="logo-strip">
          <span>{t.landing.logoStrip}</span>
          {t.landing.trustProducts.map((product) => (
            <strong key={product}>{product}</strong>
          ))}
        </section>
        <section className="section features-section" id="recursos">
          <div className="section-heading">
            <div>
              <span className="kicker">{t.landing.systemKicker}</span>
              <h2>
                {t.landing.systemTitle}
                <br />
                <em>{t.landing.systemTitleAccent}</em>
              </h2>
            </div>
            <p>{t.landing.systemDescription}</p>
          </div>
          <div className="feature-grid">
            {t.landing.featureLabels.map((label, index) => {
              const icons = [Inbox, BrainCircuit, TrendingUp];
              const IconComponent = icons[index];
              return (
                <article className={`feature-card feature-${['cyan', 'white', 'blue'][index]}`} key={label}>
                  <div className="feature-top">
                    <span className="feature-number">0{index + 1}</span>
                    <IconComponent size={22} strokeWidth={1.5} />
                  </div>
                  <h3>{label}</h3>
                  <p>{t.landing.featureTexts[index]}</p>
                  <button type="button" className="feature-explore" onClick={() => setActiveDemo(index)}>
                    {t.actions.explore} <ArrowUpRightIcon />
                  </button>
                </article>
              );
            })}
          </div>
        </section>
        {activeDemo !== null && (
          <div className="landing-demo-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveDemo(null); }}>
            <section className="landing-demo-modal" role="dialog" aria-modal="true" aria-labelledby="landing-demo-title">
              <button type="button" className="landing-demo-close" onClick={() => setActiveDemo(null)} aria-label={t.landing.demoClose}>
                <X size={18} />
              </button>
              <span className="landing-demo-kicker">{t.landing.demoEyebrow}</span>
              <h2 id="landing-demo-title">{t.landing.demos[activeDemo].title}</h2>
              <p className="landing-demo-intro">{t.landing.demos[activeDemo].intro}</p>
              <div className="landing-demo-content">
                <div className="landing-demo-steps">
                  {t.landing.demos[activeDemo].steps.map((step, stepIndex) => (
                    <div className="landing-demo-step" key={step}>
                      <span>0{stepIndex + 1}</span><p>{step}</p>
                    </div>
                  ))}
                </div>
                <div className="landing-demo-example">
                  <span className="landing-demo-example-label">{t.landing.demoExample}</span>
                  <strong>{t.landing.demos[activeDemo].exampleTitle}</strong>
                  {t.landing.demos[activeDemo].examples.map((example) => (
                    <div className="landing-demo-example-row" key={example}><i />{example}</div>
                  ))}
                  <small>{t.landing.demoDisclaimer}</small>
                </div>
              </div>
              <div className="landing-demo-footer">
                <p>{t.landing.demos[activeDemo].footnote}</p>
                <button type="button" className="button button-primary" onClick={onEnter}>
                  {t.landing.demoCta} <ArrowRight size={16} />
                </button>
              </div>
            </section>
          </div>
        )}
        <section className="section method-section" id="como-funciona">
          <div className="method-copy">
            <span className="kicker">{t.landing.methodKicker}</span>
            <h2>
              {t.landing.methodTitle}
              <br />
              <em>{t.landing.methodTitleAccent}</em>
            </h2>
            <p>{t.landing.methodDescription}</p>
            <button className="inline-link" onClick={onEnter}>
              {t.actions.meetWorkspace} <ArrowRight size={16} />
            </button>
          </div>
          <div className="method-visual">
            <div className="radar-grid">
              <div className="radar-ring ring-1" />
              <div className="radar-ring ring-2" />
              <div className="radar-ring ring-3" />
              <div className="radar-line line-1" />
              <div className="radar-line line-2" />
              <div className="radar-shape" />
              {t.landing.radarLabels.map((label, index) => (
                <span className={`radar-label label-${['top', 'right', 'bottom', 'left'][index]}`} key={label}>
                  {label}
                </span>
              ))}
            </div>
          </div>
        </section>
        <section className="landing-plans" id="plans">
          <div className="landing-plans-head">
            <span className="kicker">{t.billing.publicKicker}</span>
            <h2>{t.billing.publicTitle}</h2>
            <p>{t.billing.publicSubtitle}</p>
          </div>
          <PlanGrid
            t={t}
            cycle={planCycle}
            onCycleChange={setPlanCycle}
            current={null}
            onAction={(plan, action) => {
              if (action === 'free') onEnter();
              else if (action === 'subscribe') onSubscribe(plan, planCycle);
            }}
          />
        </section>
        <section className="cta-section" id="preços">
          <div className="cta-line" />
          <span className="kicker">{t.landing.ctaKicker}</span>
          <h2>
            {t.landing.ctaTitle}
            <br />
            <em>{t.landing.ctaTitleAccent}</em>
          </h2>
          <button className="button button-primary" onClick={onEnter}>
            {t.actions.startFree} <ArrowRight size={17} />
          </button>
        </section>
      </main>

      <footer className="site-footer" id="contato">
        <div className="footer-top">
          <Brand />
          <p>
            {t.landing.footerDescription.split('\n').map((line) => (
              <span key={line}>
                {line}
                <br />
              </span>
            ))}
          </p>
          <div className="footer-links">
            <div>
              <span>{t.landing.footerGroups.product}</span>
              <a href="#recursos">{t.landing.footerLinks[0]}</a>
              <a href="#como-funciona">{t.landing.footerLinks[1]}</a>
              <a href="#plans">{t.landing.footerLinks[2]}</a>
            </div>
            <div>
              <span>{t.landing.footerGroups.company}</span>
              <a href="#como-funciona">{t.landing.footerLinks[3]}</a>
              <a href="mailto:clarithmia@gmail.com">{t.landing.footerLinks[4]}</a>
              <a href="/terms-of-service">{language === 'pt' ? 'Termos de Serviço' : 'Terms of Service'}</a>
              <a href="/privacy-policy">{language === 'pt' ? 'Política de Privacidade' : 'Privacy Policy'}</a>
            </div>
            <div>
              <span>{t.landing.footerGroups.connect}</span>
              <a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer">
                <Instagram size={14} /> Instagram
              </a>
            </div>
          </div>
        </div>
        <div className="footer-bottom">
          <span>{t.landing.rights}</span>
          <LanguageSwitcher language={language} onChange={onLanguageChange} />
          <span>{t.landing.footerMade}</span>
        </div>
      </footer>
    </div>
  );
}

function PlugSearchIcon() { return <Plug size={15}/>; }

function BillingNavIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function Sidebar({
  collapsed,
  setCollapsed,
  active,
  setActive,
  t,
  account,
  onSignOut,
  onExit,
  attention,
  onNavigate,
}: {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  active: string;
  setActive: (value: string) => void;
  t: Translation;
  account?: SignUpResult | null;
  onSignOut?: () => void;
  onExit: () => void;
  attention: Record<string, boolean>;
  onNavigate: (id: string) => void;
}) {
  const items = [
    { id: 'main', label: t.dashboard.mainDashboard, icon: LayoutDashboard },
    { id: 'insights', label: t.dashboard.aiInsights, icon: Sparkles },
    { id: 'sources', label: t.dashboard.dataSources, icon: Database },
    { id: 'inbox', label: t.inbox.title, icon: Inbox },
    { id: 'reports', label: t.dashboard.reports, icon: FileText },
    { id: 'billing', label: t.billing.title, icon: BillingNavIcon },
  ];

  const initials = userInitials(account?.name, account?.email);
  const displayName = account?.name || 'User';
  const displayEmail = account?.email || t.dashboard.admin;

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-brand">
        <Brand compact={!collapsed} />
        <button onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
      <nav className="dash-nav">
        <span className="nav-label">{t.appNav.menu}</span>
        {items.map(({ id, label, icon: IconComponent }) => (
          <button className={active === id ? 'active' : ''} onClick={() => onNavigate(id)} key={id}>
            <IconComponent size={18} />
            {!collapsed && <span>{label}</span>}
            {attention[id] && <i className="nav-attention-dot" aria-label="Precisa de atenção"/>}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <button className="sidebar-exit-site" type="button" onClick={onExit} title={t.actions.backToSite} aria-label={t.actions.backToSite}>
          <ChevronLeft size={18} />
          {!collapsed && <span>{t.actions.backToSite}</span>}
        </button>
        <button>
          <CircleHelp size={18} />
          {!collapsed && <span>{t.dashboard.help}</span>}
        </button>
        <div className="user-profile">
          <div className="user-avatar">{initials}</div>
          {!collapsed && (
            <div className="overflow-hidden">
              <strong className="truncate block max-w-[120px]">{displayName}</strong>
              <small className="truncate block max-w-[120px]">{displayEmail}</small>
            </div>
          )}
          {!collapsed && onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              title={t.auth.signOut}
              aria-label={t.auth.signOut}
              className="ml-auto p-1.5 rounded text-neutral-400 hover:text-rose-400 hover:bg-neutral-900 transition-colors"
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

function Dashboard({
  onExit,
  initialWorkspace,
  initialTab,
  organizationId,
  userId,
  requestedPlan,
  language,
  onLanguageChange,
  t,
  account,
  onSignOut,
}: {
  onExit: () => void;
  initialWorkspace?: WorkspaceSettings;
  initialTab?: string;
  organizationId: string | null;
  userId: string | null;
  requestedPlan: PendingPlan | null;
  language: Language;
  onLanguageChange: (language: Language) => void;
  t: Translation;
  account?: SignUpResult | null;
  onSignOut: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [active, setActive] = useState(() => {
    try { return sessionStorage.getItem('clarithmia:dashboard-tab') || initialTab || 'insights'; }
    catch { return initialTab || 'insights'; }
  });
  useEffect(() => {
    try { sessionStorage.setItem('clarithmia:dashboard-tab', active); } catch { /* Storage may be unavailable in private browsing. */ }
  }, [active]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceSettings>(initialWorkspace ?? WS_DEFAULTS);
  const [members, setMembers] = useState<Member[]>([]);
  const [feedbackActions, setFeedbackActions] = useState<Record<string, FeedbackActionState>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<'all' | 'customer_service' | 'social_networks' | 'reviews'>('all');
  const [searchCatalogPlatforms, setSearchCatalogPlatforms] = useState<string[] | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [mobileHeaderMenuOpen, setMobileHeaderMenuOpen] = useState(false);
  type NotificationRow = { id: string; category: string; event_type: string; title: string; body: string; metadata: Record<string, unknown>; read_at: string | null; created_at: string };
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationError, setNotificationError] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState<string | null>(null);
  const [notificationRefresh, setNotificationRefresh] = useState(0);
  const unreadNotifications = notifications.filter((item) => !item.read_at).length;

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const loadNotifications = async () => {
      if (!organizationId) { setNotifications([]); return; }
      setNotificationsLoading(true);
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        if (active) { setNotifications([]); setNotificationError(true); setNotificationsLoading(false); }
        return;
      }
      const { data, error } = await supabase.from('notifications')
        .select('id,category,event_type,title,body,metadata,read_at,created_at')
        .eq('user_id', user.id).order('created_at', { ascending: false }).limit(40);
      if (!active) return;
      if (error) {
        console.error('[ClarithmIA Notifications] Load failed:', error.message);
        setNotificationError(true);
      } else {
        setNotifications((data ?? []) as NotificationRow[]);
        setNotificationError(false);
      }
      setNotificationsLoading(false);
      channel = supabase.channel('user-notifications-' + user.id)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + user.id }, (payload) => {
          if (!active) return;
          if (payload.eventType === 'DELETE') {
            const removed = payload.old as { id?: string };
            if (removed.id) setNotifications((current) => current.filter((item) => item.id !== removed.id));
            return;
          }
          const row = payload.new as NotificationRow;
          if (!row?.id) return;
          setNotifications((current) => [row, ...current.filter((item) => item.id !== row.id)].slice(0, 40));
        }).subscribe();
    };
    void loadNotifications();
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [organizationId, notificationRefresh]);

  const markNotificationRead = async (id: string) => {
    setNotificationBusy(id);
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('notifications').update({ read_at: readAt }).eq('id', id);
    if (error) console.error('[ClarithmIA Notifications] Mark read failed:', error.message);
    else setNotifications((current) => current.map((item) => item.id === id ? { ...item, read_at: readAt } : item));
    setNotificationBusy(null);
  };
  const markAllNotificationsRead = async () => {
    const unreadIds = notifications.filter((item) => !item.read_at).map((item) => item.id);
    if (!unreadIds.length) return;
    setNotificationBusy('all');
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('notifications').update({ read_at: readAt }).in('id', unreadIds);
    if (error) console.error('[ClarithmIA Notifications] Mark all read failed:', error.message);
    else setNotifications((current) => current.map((item) => item.read_at ? item : { ...item, read_at: readAt }));
    setNotificationBusy(null);
  };
  const deleteNotification = async (id: string) => {
    setNotificationBusy(id);
    const { error } = await supabase.from('notifications').delete().eq('id', id);
    if (error) console.error('[ClarithmIA Notifications] Delete failed:', error.message);
    else setNotifications((current) => current.filter((item) => item.id !== id));
    setNotificationBusy(null);
  };
  useEffect(() => {
    if (!searchOpen) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const token = await getAuthToken();
        const params = new URLSearchParams({ q: searchQuery, category: searchCategory });
        const response = await fetch(`/api/search?${params.toString()}`, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal });
        if (!response.ok) throw new Error(`Search API failed: ${response.status}`);
        const data = await response.json() as { integrations?: Array<{ platform: string }> };
        if (!controller.signal.aborted) setSearchCatalogPlatforms(Array.isArray(data.integrations) ? data.integrations.map((item) => item.platform) : []);
      } catch (error) {
        if (!controller.signal.aborted) { console.error('[ClarithmIA Search] Integration catalogue unavailable', error); setSearchCatalogPlatforms([]); }
      }
    })();
    return () => controller.abort();
  }, [searchOpen, searchQuery, searchCategory]);

  const [integrationSearchTarget, setIntegrationSearchTarget] = useState<PlatformId | null>(null);
  const [integrationPickerRequest, setIntegrationPickerRequest] = useState(false);
  const [returnToChatAfterConnect, setReturnToChatAfterConnect] = useState(false);
  const [attention, setAttention] = useState<Record<string, boolean>>({ insights: true, sources: true, reports: true, workspace: true });
  const clearAttention = (id: string) => setAttention((current) => ({ ...current, [id]: false }));
  const navigateTo = async (id: string) => {
    // Prepare lazy route chunks before switching the visible page, avoiding a blank Suspense frame.
    try {
      if (id === 'inbox') await import('@/components/InboxView');
      else if (id === 'sources') await import('@/components/SourcesView');
      else if (id === 'reports') await import('@/components/ReportsView');
      else if (id === 'insights') await import('@/components/AIChatView');
      else if (id === 'main') await import('@/components/DashboardAnalytics');
      else if (id === 'billing') await import('@/components/BillingView');
    } catch (error) {
      console.error('[navigation] Failed to prepare route:', id, error);
      // Let the route ErrorBoundary present the recoverable error instead of trapping navigation.
    }
    setActive(id);
    clearAttention(id);
    setSearchOpen(false);
    setNotificationsOpen(false);
    setSearchQuery('');
    setSearchCategory('all');
    setSearchCatalogPlatforms(null);
  };
  const activeLabels: Record<string, string> = {
    main: t.dashboard.mainDashboard,
    inbox: t.inbox.title,
    sources: t.dashboard.dataSources,
    insights: t.dashboard.aiInsights,
    reports: t.dashboard.reports,
    settings: t.dashboard.settings,
    workspace: 'Workspace',
    billing: t.billing.title,
  };
  const globalSearchItems = [
    {id:'insights',label:'AI Insights',desc:'Análises, tendências e inteligência',terms:'insights ia análise sentimento',kind:'section' as const},
    {id:'sources',label:'Sources',desc:'Integrações e fontes conectadas',terms:'sources integrações conexões aplicativos',kind:'section' as const},
    {id:'reports',label:'Relatórios',desc:'Relatórios, métricas e exportações',terms:'relatórios métricas exportações',kind:'section' as const},
    {id:'workspace',label:'Workspace',desc:'Organização, membros e preferências',terms:'workspace equipe membros organização',kind:'section' as const},
    {id:'settings',label:'Configurações',desc:'Conta, notificações e privacidade',terms:'configurações conta privacidade idioma notificações',kind:'section' as const},
    {id:'billing',label:'Plano e faturamento',desc:'Plano, uso e cobrança',terms:'billing plano faturamento cobrança',kind:'section' as const},
    {id:'integration-instagram',platform:'instagram' as const,label:'Instagram',desc:'Conectar conta do Instagram',terms:'instagram meta social',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-tiktok',platform:'tiktok' as const,label:'TikTok',desc:'Conectar conta do TikTok',terms:'tiktok vídeos social',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-x',platform:'x' as const,label:'X',desc:'Conectar conta do X',terms:'twitter x social',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-youtube',platform:'youtube' as const,label:'YouTube',desc:'Conectar canal do YouTube',terms:'youtube vídeos canal',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-support',platform:'support' as const,label:'Zendesk',desc:'Conectar atendimento Zendesk',terms:'zendesk suporte atendimento helpdesk',category:'customer_service' as const,kind:'integration' as const},
    {id:'integration-appstore',platform:'appstore' as const,label:'App Store',desc:'Conectar avaliações da App Store',terms:'app store apple avaliações',category:'reviews' as const,kind:'integration' as const},
    {id:'integration-playstore',platform:'playstore' as const,label:'Google Play',desc:'Conectar avaliações do Google Play',terms:'google play android avaliações',category:'reviews' as const,kind:'integration' as const},
    {id:'integration-facebook',platform:'facebook' as const,label:'Facebook',desc:'Conectar página do Facebook',terms:'facebook meta social',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-linkedin',platform:'linkedin' as const,label:'LinkedIn',desc:'Conectar página do LinkedIn',terms:'linkedin social empresa',category:'social_networks' as const,kind:'integration' as const},
    {id:'integration-webhook',platform:'webhook' as const,label:'Webhook',desc:'Configurar integração via Webhook',terms:'webhook api endpoint',category:'customer_service' as const,kind:'integration' as const}
  ];

  const initials = userInitials(account?.name, account?.email);

  return (
    <div className="dashboard-shell">
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        active={active}
        setActive={setActive}
        t={t}
        account={account}
        onSignOut={onSignOut}
        onExit={onExit}
        attention={attention}
        onNavigate={navigateTo}
      />
      <MobileNav
        t={t}
        active={active}
        menuOpen={menuOpen}
        onSelect={navigateTo}
        onOpenMenu={() => setMenuOpen(true)}
      />
      {menuOpen && (
        <MenuDrawer
          t={t}
          active={active}
          workspaceName={workspace.name}
          onSelect={(id) => {
            navigateTo(id);
            setMenuOpen(false);
          }}
          onClose={() => setMenuOpen(false)}
          onExit={() => {
            setMenuOpen(false);
            onExit();
          }}
        />
      )}
      <div className="mobile-utility-menu-wrap">
        <button
          type="button"
          className="mobile-utility-menu-trigger"
          aria-label={mobileHeaderMenuOpen ? 'Fechar menu de ferramentas' : 'Abrir menu de ferramentas'}
          aria-expanded={mobileHeaderMenuOpen}
          onClick={() => setMobileHeaderMenuOpen((open) => !open)}
        >
          {mobileHeaderMenuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        {mobileHeaderMenuOpen && (
          <>
            <button className="mobile-utility-menu-backdrop" aria-label="Fechar menu" onClick={() => setMobileHeaderMenuOpen(false)} />
            <nav className="mobile-utility-drawer" aria-label="Ferramentas rápidas">
              <div className="mobile-utility-drawer-heading">
                <span>ACESSO RÁPIDO</span>
                <button type="button" onClick={() => setMobileHeaderMenuOpen(false)} aria-label="Fechar menu"><X size={18}/></button>
              </div>
              <button type="button" onClick={() => { navigateTo('workspace'); setMobileHeaderMenuOpen(false); }}><Building2 size={19}/><span>Workspace</span>{attention.workspace && <i className="header-attention-dot"/>}</button>
              <button type="button" onClick={() => { setSearchOpen(true); setNotificationsOpen(false); setSearchCategory('all'); setSearchCatalogPlatforms(null); setMobileHeaderMenuOpen(false); }}><Search size={19}/><span>{t.dashboard.search}</span></button>
              <button type="button" onClick={() => { setNotificationsOpen((v) => !v); setSearchOpen(false); setMobileHeaderMenuOpen(false); }}><Bell size={19}/><span>Notificações</span>{unreadNotifications > 0 && <em>{unreadNotifications > 99 ? '99+' : unreadNotifications}</em>}</button>
              <button type="button" onClick={() => { navigateTo('settings'); setMobileHeaderMenuOpen(false); }}><Settings size={19}/><span>Configurações</span></button>
            </nav>
          </>
        )}
      </div>
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="dash-breadcrumb">
            <span>{t.dashboard.workspace}</span>
            <ChevronRight size={14} />
            <strong>{activeLabels[active]}</strong>
          </div>
          <div className="dash-header-actions">
            <button className="header-workspace-button" onClick={() => navigateTo('workspace')} aria-label="Workspace" title="Workspace"><Building2 size={19}/><span>Workspace</span>{attention.workspace && <i className="header-attention-dot"/>}</button>
            <button className="search-button header-icon-action" aria-label={t.dashboard.search} title={t.dashboard.search} onClick={() => { setSearchOpen(true); setNotificationsOpen(false); setSearchCategory('all'); setSearchCatalogPlatforms(null); }}>
              <Search size={20} />
              <span>{t.dashboard.search}</span>
              <kbd>⌘ K</kbd>
            </button>
            <button className="icon-button header-icon-action notification-trigger" aria-label={`Notificações${unreadNotifications ? `: ${unreadNotifications} não lidas` : ''}`} title="Notificações" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen((v) => !v); setSearchOpen(false); }}>
              <Bell size={19} />
              {unreadNotifications > 0 && <span className="notification-count">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}
            </button>
            <button className="header-settings-button" onClick={() => navigateTo('settings')} aria-label="Configurações" title="Configurações"><Settings size={19}/></button>
          </div>
        </header>
        {searchOpen && <div className="global-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) setSearchOpen(false); }}>
          <section className="global-search-panel" role="dialog" aria-modal="true" aria-label="Pesquisa global">

            <div className="global-search-input"><Search size={19}/><input autoFocus value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Pesquisar páginas, áreas e recursos..." onKeyDown={(event) => { if (event.key === 'Escape') setSearchOpen(false); }}/><kbd>ESC</kbd><button onClick={() => setSearchOpen(false)} aria-label="Fechar pesquisa"><X size={17}/></button></div>
            <p className="global-panel-label">{searchQuery.trim() ? 'RESULTADOS' : 'ACESSO RÁPIDO'}</p>
            <div className="global-search-results">
              {globalSearchItems.filter((item) => item.kind === 'section' && (!searchQuery.trim() || (item.label+' '+item.desc+' '+item.terms).toLocaleLowerCase().includes(searchQuery.toLocaleLowerCase()))).map((item) => <button className="global-result" key={item.id} onClick={() => navigateTo(item.id)}><span className="global-result-icon"><Search size={15}/></span><span><strong>{item.label}</strong><small>{item.desc}</small></span>{attention[item.id] && <i className="global-result-dot"/>}<ChevronRight size={16}/></button>)}
              <div className="global-search-category-filters" role="group" aria-label="Filtrar integrações por função">
                {[{id:'customer_service',label:'Integração de atendimento ao cliente'},{id:'social_networks',label:'Integração redes sociais'},{id:'reviews',label:'Integrações de avaliação'}].map((category) => <button type="button" key={category.id} aria-pressed={searchCategory === category.id} className={searchCategory === category.id ? 'active' : ''} onClick={() => setSearchCategory(searchCategory === category.id ? 'all' : category.id as typeof searchCategory)}>{category.label}</button>)}
              </div>
              {globalSearchItems.filter((item) => item.kind === 'integration' && (searchCatalogPlatforms === null || searchCatalogPlatforms.includes(item.platform)) && (searchCategory === 'all' || item.category === searchCategory) && (!searchQuery.trim() || (item.label+' '+item.desc+' '+item.terms).toLocaleLowerCase().includes(searchQuery.toLocaleLowerCase()))).map((item) => <button className="global-result" key={item.id} onClick={() => { if (!item.platform) return; setIntegrationSearchTarget(item.platform); navigateTo('sources'); }}><span className="global-result-icon"><PlugSearchIcon/></span><span><strong>{item.label}</strong><small>{item.desc}</small></span><ChevronRight size={16}/></button>)}
              {searchQuery.trim() && !globalSearchItems.some((item) => (item.label+' '+item.desc+' '+item.terms).toLocaleLowerCase().includes(searchQuery.toLocaleLowerCase()) && (item.kind === 'section' || (searchCategory === 'all' || item.category === searchCategory)) && (item.kind !== 'integration' || searchCatalogPlatforms === null || searchCatalogPlatforms.includes(item.platform))) && <div className="global-search-empty">Nenhuma área ou integração encontrada. Feedbacks individuais são pesquisados exclusivamente no Inbox.</div>}
            </div>
            <p className="global-search-footnote">A pesquisa global não inclui feedbacks individuais. Para isso, utilize o Inbox.</p>
          </section>
        </div>}
        {notificationsOpen && <div className="notification-popover" role="dialog" aria-label="Central de notificações">
          <div className="notification-head">
            <div><strong>Notificações {unreadNotifications > 0 && <span className="notification-unread-label">{unreadNotifications} não lidas</span>}</strong><small>Alertas importantes do ClarithmIA</small></div>
            <div className="notification-head-actions">
              {unreadNotifications > 0 && <button className="notification-mark-all" disabled={notificationBusy === 'all'} onClick={() => void markAllNotificationsRead()}>Marcar todas como lidas</button>}
              <button onClick={() => setNotificationsOpen(false)} aria-label="Fechar"><X size={16}/></button>
            </div>
          </div>
          <div className="notification-list" aria-live="polite">
            {notificationsLoading ? <div className="notification-state"><span className="notification-spinner"/>Carregando notificações...</div>
              : notificationError ? <div className="notification-state"><strong>Não foi possível carregar</strong><span>Verifique sua conexão e tente novamente.</span><button onClick={() => { setNotificationError(false); setNotificationRefresh((current) => current + 1); }}>Tentar novamente</button></div>
              : notifications.length === 0 ? <div className="notification-empty"><Bell size={24}/><strong>Nenhuma notificação</strong><span>Quando houver algo que precise da sua atenção, aparecerá aqui.</span></div>
              : notifications.map((item) => <article className={`notification-item ${item.read_at ? 'is-read' : 'is-unread'}`} key={item.id}>
                <span className={`notification-item-icon category-${item.category}`}>{item.category === 'integrations' ? <Plug size={15}/> : item.category === 'sentiment' ? <BrainCircuit size={15}/> : item.category === 'workspace' ? <Building2 size={15}/> : <Bell size={15}/>}</span>
                <div className="notification-item-content">
                  <div className="notification-item-title"><strong>{item.title}</strong>{!item.read_at && <i aria-label="Não lida"/>}</div>
                  <p>{item.body}</p>
                  <time dateTime={item.created_at}>{new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.created_at))}</time>
                  <div className="notification-item-actions">
                    {!item.read_at && <button disabled={notificationBusy === item.id} onClick={() => void markNotificationRead(item.id)}>Marcar como lida</button>}
                    <button disabled={notificationBusy === item.id} onClick={() => void deleteNotification(item.id)}>Excluir</button>
                  </div>
                </div>
              </article>)}
          </div>
          <div className="notification-foot"><span>As notificações são pessoais e respeitam suas preferências.</span><button onClick={() => navigateTo('settings')}>Configurar <ChevronRight size={14}/></button></div>
        </div>}
        <Suspense fallback={<div className="dashboard-content" role="status" aria-live="polite">{language === 'pt' ? 'Carregando área…' : 'Loading section…'}</div>}>
        {active === 'inbox' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="InboxView" label={activeLabels[active]}>
              <InboxView t={t} actions={feedbackActions} onActionsChange={setFeedbackActions} />
            </ErrorBoundary>
          </div>
        ) : active === 'sources' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="SourcesView" label={activeLabels[active]}>
              <SourcesView t={t} connectPlatform={integrationSearchTarget} openPickerRequest={integrationPickerRequest} onPickerRequestHandled={() => setIntegrationPickerRequest(false)} onConnectRequestHandled={() => setIntegrationSearchTarget(null)} onIntegrationConnected={() => { if (returnToChatAfterConnect) { setReturnToChatAfterConnect(false); navigateTo('insights'); } }} onIntegrationFlowCancelled={() => setReturnToChatAfterConnect(false)} />
            </ErrorBoundary>
          </div>
        ) : active === 'reports' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="ReportsView" label={activeLabels[active]}>
              <ReportsView t={t} />
            </ErrorBoundary>
          </div>
        ) : active === 'insights' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="AIChatView" label={activeLabels[active]}>
              <AIChatView t={t} storageKey={userId && organizationId ? 'clarithmia:chat:v1:' + userId + ':' + organizationId : null} organizationId={organizationId} onNavigate={navigateTo} onConnectIntegration={() => { setReturnToChatAfterConnect(true); setIntegrationPickerRequest(true); navigateTo('sources'); }} />
            </ErrorBoundary>
          </div>
        ) : active === 'workspace' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="WorkspaceView" label={activeLabels[active]}>
              <WorkspaceView
                t={t}
                settings={workspace}
                onSettingsSave={setWorkspace}
                members={members}
                onMembersChange={setMembers}
              />
            </ErrorBoundary>
          </div>
        ) : active === 'settings' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="SettingsCenter" label={activeLabels[active]}>
              <SettingsCenter language={language} onLanguageChange={onLanguageChange} email={account?.email} onSignOut={onSignOut} onOpenWorkspace={() => setActive('workspace')} />
            </ErrorBoundary>
          </div>
        ) : active === 'billing' ? (
          <div className="dashboard-content" key={active}>
            <ErrorBoundary key="BillingView" label={activeLabels[active]}>
              <BillingView
                t={t}
                workspaceName={workspace.name}
                organizationId={organizationId}
                seatsUsed={members.length}
                requestedPlan={requestedPlan}
              />
            </ErrorBoundary>
          </div>
        ) : (
          <DashboardAnalytics key={active} language={language} onNavigate={setActive} />
        )}
        </Suspense>    </main>
    </div>
  );
}

function SmileIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />
    </svg>
  );
}

function ArrowUpRightIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M3 13 13 3M6 3h7v7" />
    </svg>
  );
}

function XBrandIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M17.5 3h3l-7.1 8.1L21.7 21h-6l-4.7-6.1L5.6 21H2.5l7.6-8.7L2.3 3h6.1l4.3 5.6L17.5 3zm-1 16h1.7L7.5 4.7H5.7L16.5 19z" />
    </svg>
  );
}

function App() {
  const auth = useSyncExternalStore(authRecovery.subscribe, authRecovery.getSnapshot, authRecovery.getSnapshot);
  const [view, setView] = useState<'landing' | 'pricing' | 'signin' | 'signup' | 'onboarding' | 'dashboard'>('landing');
  const [language, setLanguage] = useState<Language>('en');
  const [account, setAccount] = useState<SignUpResult | null>(null);
  const [onboardingDone, setOnboardingDone] = useState(false);
  const [initialWorkspace, setInitialWorkspace] = useState<WorkspaceSettings | undefined>(undefined);
  const [pendingPlan, setPendingPlan] = useState<PendingPlan | null>(null);
  const [dashboardTab, setDashboardTab] = useState('main');
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [organizationReady, setOrganizationReady] = useState(!isSupabaseConfigured());
  const [organizationError, setOrganizationError] = useState<string | null>(null);
  const t = getTranslation(language);

  useEffect(() => {
    const userId = auth.session?.user?.id;
    if (!userId) return;
    let active = true;
    void supabase.from('user_preferences').select('language').eq('user_id', userId).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) { console.warn('[ClarithmIA] Could not restore account language preference:', error.message); return; }
      if (data?.language === 'pt' || data?.language === 'en') setLanguage(data.language);
    });
    return () => { active = false; };
  }, [auth.session?.user?.id]);

  // The singleton controller subscribes before SDK initialization and survives StrictMode.
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    if (canAccessProtected(auth) && auth.session) {
      const user = auth.session.user;
      const fullName = String(user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'User');
      setAccount({ name: fullName, email: user.email ?? '' });
      setOrganizationReady(false);
      void (async () => {
        const { data, error } = await supabase.from('organization_members').select('organization_id, role').eq('user_id', user.id);
        if (error) { setOrganizationError('Não foi possível verificar sua organização. Tente novamente.'); return; }
        if (!data || data.length === 0) {
          setOnboardingDone(false);
          const workspaceName = `Workspace - ${fullName}`;
          const workspaceSlug = `${fullName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'workspace'}-${user.id.slice(0, 8)}`;
          await provisionAndEnter(workspaceName, workspaceSlug);
          return;
        }
        if (data.length > 1) { setOrganizationError('Esta conta pertence a mais de uma organização. A seleção de organização precisa ser configurada antes de continuar.'); return; }
        const { data: org, error: orgError } = await supabase.from('organizations').select('name, slug').eq('id', data[0].organization_id).single();
        if (orgError || !org) { setOrganizationError('Não foi possível carregar os dados da organização.'); return; }
        setOrganizationId(data[0].organization_id);
        setInitialWorkspace({ ...WS_DEFAULTS, name: org.name, slug: org.slug });
        setOnboardingDone(true);
        let restoredTab: string | null = null;
        try { restoredTab = sessionStorage.getItem('clarithmia:dashboard-tab'); } catch { /* Session storage may be unavailable. */ }
        setDashboardTab(restoredTab || (user.user_metadata?.clarithmia_first_chat_completed === false ? 'insights' : 'main'));
        setOrganizationReady(true);
        setView((previous) => ['landing', 'signin', 'signup', 'onboarding'].includes(previous) ? 'dashboard' : previous);
      })();
    } else {
      setAccount(null);
      setOrganizationReady(!isSupabaseConfigured());
      setOrganizationError(null);
      if (auth.status === 'anonymous') {
        setOnboardingDone(false);
        setView(auth.returnToSignIn ? 'signin' : 'landing');
      }
    }
  }, [auth]);

  function openDashboard(tab: string) {
    if (isSupabaseConfigured() && !canAccessProtected(authRecovery.getSnapshot())) return;
    setDashboardTab(tab);
    setView('dashboard');
  }

  // This is a navigation preference only (never an authorization claim).
  // Persist it on the authenticated user so first-visit routing follows the account
  // across browsers and devices.
  useEffect(() => {
    const user = auth.session?.user;
    if (!user || view !== 'dashboard' || dashboardTab !== 'insights' ||
      user.user_metadata?.clarithmia_first_chat_completed !== false) return;
    let cancelled = false;
    void supabase.auth.updateUser({
      data: { ...user.user_metadata, clarithmia_first_chat_completed: true },
    }).then(({ error }) => {
      if (error && !cancelled) console.warn('[ClarithmIA] Could not persist first Chat IA visit:', error.message);
    });
    return () => { cancelled = true; };
  }, [auth.session?.user?.id, auth.session?.user?.user_metadata?.clarithmia_first_chat_completed, view, dashboardTab]);

  function enterFromLanding() {
    setPendingPlan(null);
    if (!account) return setView('signup');
    if (!onboardingDone) return setView('onboarding');
    openDashboard('main');
  }

  function signInFromLanding() {
    setPendingPlan(null);
    if (account) return openDashboard('main');
    setView('signin');
  }

  function openPricing() {
    if (account) {
      setPendingPlan(null);
      return openDashboard('billing');
    }
    setView('pricing');
  }

  function subscribeToPlan(plan: PlanId, cycle: Cycle) {
    setPendingPlan({ plan, cycle });
    if (account) return openDashboard('billing');
    setView('signup');
  }

  function leaveAuth() {
    setPendingPlan(null);
    setView('landing');
  }

  function completeSignUp(result: SignUpResult) {
    // Auth restoration owns workspace provisioning. Starting it here as well
    // could race the auth listener and create duplicate organizations.
    setAccount(result);
  }

  async function completeSignIn(email: string) {
    setAccount((prev) => prev ?? { name: email.split('@')[0] ?? email, email });
    setOnboardingDone(true);
    const { data } = await supabase.auth.getSession();
    const firstChatPending = data.session?.user.user_metadata?.clarithmia_first_chat_completed === false;
    openDashboard(pendingPlan ? 'billing' : firstChatPending ? 'insights' : 'main');
  }

  async function provisionAndEnter(name: string, slug: string, preferences?: OnboardingResult) {
    setOrganizationError(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (isSupabaseConfigured() && !token) throw new Error('Sua sessão expirou. Entre novamente.');
      if (isSupabaseConfigured()) {
        const response = await fetch('/api/organizations', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ name, slug }) });
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('application/json')) {
          throw new Error('O serviço de configuração da organização não respondeu corretamente. Tente novamente em instantes.');
        }
        const payload = await response.json() as { organization?: { id: string; name: string; slug: string }; error?: { message?: string } };
        if (!response.ok || !payload.organization) throw new Error(payload.error?.message || 'Não foi possível criar sua organização.');
        setOrganizationId(payload.organization.id);
        setInitialWorkspace({ ...WS_DEFAULTS, name: payload.organization.name, slug: payload.organization.slug, ...(preferences ? { alerts: preferences.alerts, digest: preferences.digest, autoTag: preferences.autoTag } : {}) });
      } else { setOrganizationId(null); setInitialWorkspace({ ...WS_DEFAULTS, name, slug }); }
      setOnboardingDone(true); setOrganizationReady(true); openDashboard(pendingPlan ? 'billing' : 'insights');
    } catch (error) { setOrganizationError(error instanceof Error ? error.message : 'Falha ao configurar a organização.'); setOrganizationReady(true); }
  }

  function completeOnboarding(result: OnboardingResult) { void provisionAndEnter(result.name, result.slug, result); }

  function skipOnboarding() {
    // Never infer an organization name from an email domain: personal providers
    // such as Gmail are identity providers, not the user's organization.
    const fallbackName = 'Minha organização';
    const fallbackSlug = 'minha-organizacao';
    void provisionAndEnter(fallbackName, fallbackSlug);
  }

  async function handleSignOut() {
    if (isSupabaseConfigured() && !await authRecovery.signOut()) return;
    setAccount(null);
    setOrganizationId(null);
    setOnboardingDone(false);
    setPendingPlan(null);
    setView('signin');
  }

  function handleReturnToSite() {
    // Navigation only: preserve the authenticated Supabase session and account state.
    setView('landing');
  }

  const legalPath = window.location.pathname.replace(/\/$/, '');
  if (legalPath === '/privacy-policy' || legalPath === '/terms-of-service') {
    return <LegalPage document={legalPath === '/privacy-policy' ? 'privacy' : 'terms'} language={language} />;
  }

  const noticePlan = pendingPlan ? t.billing.plans[pendingPlan.plan].name : null;

  // Initial loading state while restoring session and tenant membership.
  if (isSupabaseConfigured() && (auth.status === 'checking' || (canAccessProtected(auth) && !organizationReady && !organizationError))) {
    return (
      <div className="clarithmia-loading-screen" role="status" aria-live="polite">
        <div className="clarithmia-loading-orbit clarithmia-loading-orbit-one" />
        <div className="clarithmia-loading-orbit clarithmia-loading-orbit-two" />
        <div className="clarithmia-loading-content">
          <Brand compact loading />
          <div className="clarithmia-loading-mark" aria-hidden="true">
            <span /><span /><span /><span /><span />
          </div>
          <strong>ClarithmIA</strong>
          <p>Preparando seu workspace</p>
          <div className="clarithmia-loading-track"><span /></div>
        </div>
        <span className="clarithmia-loading-caption">FEEDBACK INTELLIGENCE</span>
      </div>
    );
  }

  // Global gate: evaluated before view/navigation/account state, including onboarding.
  if (isSupabaseConfigured() && !canAccessProtected(auth) && auth.status !== 'anonymous') {
    return (
      <ErrorBoundary label="Password recovery">
        <ResetPassword t={t} language={language} onLanguageChange={setLanguage} auth={auth}
          onUpdate={(password) => authRecovery.updatePassword(password)} onBack={() => authRecovery.signOut()} />
      </ErrorBoundary>
    );
  }

  if (organizationError) {
    return <div className="min-h-screen flex flex-col items-center justify-center bg-black text-neutral-200 p-6 text-center"><p role="alert" className="mb-4">{organizationError}</p><button className="ws-btn primary" onClick={() => { setOrganizationError(null); setOrganizationReady(false); void supabase.auth.getSession().then(({ data }) => { if (data.session) { const user = data.session.user; const fullName = String(user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'User'); setAccount({ name: fullName, email: user.email ?? '' }); setView('onboarding'); setOrganizationReady(true); } }); }}>Tentar novamente</button></div>;
  }

  if (view === 'landing') {
    return (
      <LandingPage
        onEnter={enterFromLanding}
        onSignIn={signInFromLanding}
        onSubscribe={subscribeToPlan}
        language={language}
        onLanguageChange={setLanguage}
        t={t}
      />
    );
  }
  if (view === 'pricing') {
    return (
      <ErrorBoundary label="Pricing">
        <PricingPage
          t={t}
          language={language}
          onLanguageChange={setLanguage}
          onBack={() => setView('landing')}
          onSignIn={() => setView('signin')}
          onSubscribe={subscribeToPlan}
          onStartFree={() => {
            setPendingPlan(null);
            setView('signup');
          }}
        />
      </ErrorBoundary>
    );
  }
  if (view === 'signin') {
    return (
      <ErrorBoundary label="Sign in">
        <SignIn
          t={t}
          language={language}
          onLanguageChange={setLanguage}
          onBack={leaveAuth}
          onSuccess={completeSignIn}
          onSwitchToSignUp={() => setView('signup')}
          recoveryUpdated={auth.passwordUpdated}
          planNotice={noticePlan ? t.auth.noticeSignIn.replace('{plan}', noticePlan) : undefined}
        />
      </ErrorBoundary>
    );
  }
  if (view === 'signup') {
    return (
      <ErrorBoundary label="Sign up">
        <SignUp
          t={t}
          language={language}
          onLanguageChange={setLanguage}
          onBack={leaveAuth}
          onSuccess={completeSignUp}
          onSwitchToSignIn={() => setView('signin')}
          planNotice={noticePlan ? t.auth.noticeSignUp.replace('{plan}', noticePlan) : undefined}
        />
      </ErrorBoundary>
    );
  }
  if (view === 'onboarding') {
    return (
      <ErrorBoundary label="Onboarding">
        <OnboardingWizard
          t={t}
          language={language}
          onLanguageChange={setLanguage}
          onComplete={completeOnboarding}
          onSkip={skipOnboarding}
          defaultName={undefined}
        />
      </ErrorBoundary>
    );
  }

  // Route protection for dashboard: if not authenticated in configured mode, redirect to signin
  if (isSupabaseConfigured() && (!canAccessProtected(auth) || !account)) {
    return (
      <ErrorBoundary label="Sign in">
        <SignIn
          t={t}
          language={language}
          onLanguageChange={setLanguage}
          onBack={leaveAuth}
          onSuccess={completeSignIn}
          onSwitchToSignUp={() => setView('signup')}
          recoveryUpdated={auth.passwordUpdated}
          planNotice={noticePlan ? t.auth.noticeSignIn.replace('{plan}', noticePlan) : undefined}
        />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary label="Dashboard">
      <Dashboard
        onExit={handleReturnToSite}
        initialWorkspace={initialWorkspace}
        initialTab={dashboardTab}
        organizationId={organizationId}
        userId={auth.session?.user?.id ?? null}
        requestedPlan={pendingPlan}
        language={language}
        onLanguageChange={setLanguage}
        t={t}
        account={account}
        onSignOut={handleSignOut}
      />
    </ErrorBoundary>
  );
}

export default App;
