import { useEffect, useState } from 'react';
import type { Translation } from '@/i18n';
import { getAuthToken, supabase } from '@/lib/supabase';
import {
  BL_FEEDBACK,
  BL_PRICE,
  BL_SEATS,
  BlIcon,
  PlanGrid,
  blMoney,
  type Cycle,
  type PlanId,
  type PlanAction,
} from '@/components/PlanGrid';

export type { Cycle, PlanId };
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due' | 'canceling' | 'canceled' | 'expired';
export type BillingState = { plan: PlanId; cycle: Cycle; status: SubscriptionStatus };
export type PendingPlan = { plan: PlanId; cycle: Cycle };

type PlanRecord = {
  code: PlanId;
  display_name: string;
  monthly_price_cents: number;
  annual_monthly_equivalent_cents: number;
  seat_limit: number | null;
  feedback_limit: number | null;
};
type SubscriptionRecord = {
  plan_code: PlanId;
  billing_cycle: Cycle;
  status: SubscriptionStatus;
  provider: 'internal' | 'creem';
  current_period_start: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
};

function BlMeter({ label, used, limit, locale, unlimitedText, limitText }: {
  label: string; used: number; limit: number | null; locale: string; unlimitedText: string; limitText: string;
}) {
  const nf = new Intl.NumberFormat(locale);
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const over = limit !== null && used >= limit;
  return (
    <div className="bl-meter">
      <div className="bl-meter-head">
        <span>{label}</span>
        <strong>{limit !== null ? `${nf.format(used)} / ${nf.format(limit)}` : `${nf.format(used)} · ${unlimitedText}`}</strong>
      </div>
      {limit !== null ? (
        <div className="bl-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label}>
          <i className={over ? 'over' : ''} style={{ width: `${pct}%` }} />
        </div>
      ) : <div className="bl-track unlimited" aria-hidden="true"><i /></div>}
      {over && <small className="bl-meter-warn">{limitText}</small>}
    </div>
  );
}

function BillingView({ t, workspaceName, organizationId, seatsUsed, requestedPlan }: {
  t: Translation; workspaceName: string; organizationId: string | null; seatsUsed: number; requestedPlan?: PendingPlan | null;
}) {
  const b = t.billing;
  const locale = b.locale;
  const isPt = locale.toLowerCase().startsWith('pt');
  const simulationEnabled = import.meta.env.VITE_BILLING_SIMULATION_UI === 'true';
  const copy = isPt
    ? { loading: 'Carregando dados de cobrança…', loadError: 'Não foi possível carregar os dados de cobrança.', unavailable: 'A alteração de planos e o checkout ainda não estão disponíveis. Sua assinatura não foi modificada.', free: 'Plano gratuito', active: 'Ativo', trialing: 'Período de avaliação', past_due: 'Pagamento pendente', canceling: 'Cancelamento agendado', canceled: 'Cancelado', expired: 'Expirado', provider: 'Provedor', internal: 'ClarithmIA (sem gateway)', period: 'Início do período', end: 'Fim do período', noPeriod: 'Sem período de cobrança definido', noInvoices: 'Nenhuma fatura disponível.', noCard: 'Nenhum método de pagamento cadastrado.', demoNotice: 'O checkout ainda não está conectado. Nenhuma cobrança será realizada nesta etapa.', simulationSuccess: 'Simulação concluída. Os dados da assinatura foram atualizados.', simulationCancel: 'Cancelar assinatura simulada?', simulationResume: 'Retomar assinatura simulada?', cancel: 'Simular cancelamento', resume: 'Retomar assinatura' }
    : { loading: 'Loading billing data…', loadError: 'Billing data could not be loaded.', unavailable: 'Plan changes and checkout are not available yet. Your subscription was not changed.', free: 'Free plan', active: 'Active', trialing: 'Trialing', past_due: 'Payment pending', canceling: 'Cancellation scheduled', canceled: 'Canceled', expired: 'Expired', provider: 'Provider', internal: 'ClarithmIA (no gateway)', period: 'Period started', end: 'Period ends', noPeriod: 'No billing period defined', noInvoices: 'No invoices available.', noCard: 'No payment method registered.', demoNotice: 'Checkout is not connected yet. No charge will be made at this stage.', simulationSuccess: 'Simulation completed. Subscription data has been updated.', simulationCancel: 'Cancel the simulated subscription?', simulationResume: 'Resume the simulated subscription?', cancel: 'Simulate cancellation', resume: 'Resume subscription' };

  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(null);
  const [feedbackUsed, setFeedbackUsed] = useState(0);
  const [memberCount, setMemberCount] = useState(seatsUsed);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!organizationId) {
        setError(copy.loadError);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      // Match the database enforcement window: feedback usage is counted per UTC calendar month.
      const now = new Date();
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
      const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
      const [planResult, subscriptionResult, feedbackResult, memberResult] = await Promise.all([
        supabase.from('billing_plans').select('code,display_name,monthly_price_cents,annual_monthly_equivalent_cents,seat_limit,feedback_limit').eq('is_active', true).order('monthly_price_cents'),
        supabase.from('organization_subscriptions').select('plan_code,billing_cycle,status,provider,current_period_start,current_period_end,cancel_at_period_end').eq('organization_id', organizationId).maybeSingle(),
        supabase.from('feedback').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).gte('received_at', monthStart).lt('received_at', nextMonthStart),
        supabase.from('organization_members').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId),
      ]);
      if (!active) return;
      if (planResult.error || subscriptionResult.error || feedbackResult.error || memberResult.error) {
        setError(copy.loadError);
      } else {
        setPlans((planResult.data ?? []) as PlanRecord[]);
        setSubscription((subscriptionResult.data ?? null) as SubscriptionRecord | null);
        setFeedbackUsed(feedbackResult.count ?? 0);
        setMemberCount(memberResult.count ?? 0);
        if (subscriptionResult.data?.billing_cycle) setCycle(subscriptionResult.data.billing_cycle as Cycle);
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [organizationId, copy.loadError, refreshToken]);

  const priceOverrides = Object.fromEntries(plans.map((plan) => [plan.code, {
    monthly: plan.monthly_price_cents / 100,
    annual: plan.annual_monthly_equivalent_cents / 100,
  }])) as Partial<Record<PlanId, Record<Cycle, number>>>;
  const current = subscription?.plan_code ?? 'free';
  const currentPlan = plans.find((plan) => plan.code === current);
  const status = subscription?.status ?? 'active';
  const statusLabel = current === 'free' ? copy.free : copy[status];
  const money = currentPlan
    ? (subscription?.billing_cycle === 'annual' ? currentPlan.annual_monthly_equivalent_cents : currentPlan.monthly_price_cents) / 100
    : BL_PRICE[current][subscription?.billing_cycle ?? 'monthly'];
  const date = (value: string | null) => value
    ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value))
    : copy.noPeriod;

  async function runSimulation(action: 'change_plan' | 'cancel' | 'resume', plan?: PlanId) {
    if (!simulationEnabled || saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error(isPt ? 'Sua sessão expirou. Entre novamente.' : 'Your session expired. Please sign in again.');
      const response = await fetch('/api/billing/simulate', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ action, ...(action === 'change_plan' ? { plan, cycle } : {}) }),
      });
      const payload = await response.json() as { error?: { message?: string }; simulated?: boolean };
      if (!response.ok || !payload.simulated) throw new Error(payload.error?.message || copy.unavailable);
      setNotice(copy.simulationSuccess);
      setRefreshToken((value) => value + 1);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : copy.unavailable);
    } finally {
      setSaving(false);
    }
  }

  function onPlanAction(plan: PlanId, action: PlanAction) {
    if (action !== 'current' && action !== 'free') {
      if (simulationEnabled) void runSimulation('change_plan', plan);
      else setNotice(copy.unavailable);
    }
  }

  return (
    <div className="ws-view bl-view">
      <header className="ws-head">
        <p className="ws-kicker">{b.kicker}</p>
        <h1>{b.title}</h1>
        <p className="ws-sub">{b.subtitle}</p>
      </header>

      {loading ? (
        <section className="ws-card bl-summary"><p>{copy.loading}</p></section>
      ) : error ? (
        <section className="ws-card bl-summary" role="alert"><p>{error}</p></section>
      ) : (
        <>
          <section className="ws-card bl-summary" aria-labelledby="bl-current-title">
            <div className="bl-summary-main">
              <p className="bl-label">{b.currentPlan} · {workspaceName}</p>
              <div className="bl-summary-title">
                <h2 id="bl-current-title">{b.plans[current].name}</h2>
                <span className={`bl-status ${status}`}><i />{statusLabel}</span>
              </div>
              <p className="bl-summary-sub">
                {current === 'free' ? b.noPaymentRequired : `${blMoney(locale, money)}${b.perMonth} · ${subscription?.billing_cycle === 'annual' ? b.billedAnnually : b.billedMonthly}`}
              </p>
              <div className="bl-summary-actions">
                <span className="bl-label">{copy.provider}: {subscription?.provider === 'creem' ? 'Creem' : copy.internal}</span>
                {simulationEnabled && current !== 'free' && status === 'canceling' && (
                  <button type="button" className="ws-btn primary" disabled={saving} onClick={() => { if (window.confirm(copy.simulationResume)) void runSimulation('resume'); }}>{copy.resume}</button>
                )}
                {simulationEnabled && current !== 'free' && status !== 'canceling' && (
                  <button type="button" className="ws-btn danger-ghost" disabled={saving} onClick={() => { if (window.confirm(copy.simulationCancel)) void runSimulation('cancel'); }}>{copy.cancel}</button>
                )}
              </div>
              {subscription?.current_period_start && (
                <p className="bl-summary-sub">{copy.period}: {date(subscription.current_period_start)}</p>
              )}
              {subscription?.current_period_end && (
                <p className="bl-summary-sub">{copy.end}: {date(subscription.current_period_end)}</p>
              )}
            </div>
            <div className="bl-usage">
              <h3>{b.usage}</h3>
              <BlMeter label={b.seats} used={memberCount} limit={currentPlan?.seat_limit ?? BL_SEATS[current]} locale={locale} unlimitedText={b.unlimited} limitText={b.limitReached} />
              <BlMeter label={b.feedbackVolume} used={feedbackUsed} limit={currentPlan?.feedback_limit ?? BL_FEEDBACK[current]} locale={locale} unlimitedText={b.unlimited} limitText={b.limitReached} />
            </div>
          </section>

          <section aria-labelledby="bl-plans-title">
            <PlanGrid t={t} cycle={cycle} onCycleChange={setCycle} current={current} priceOverrides={priceOverrides}
              heading={<div><h2 id="bl-plans-title">{b.comparePlans}</h2><p>{b.pricesNote}</p></div>}
              onAction={onPlanAction} />
          </section>

          <section className="ws-card bl-summary" aria-label={isPt ? 'Histórico e pagamento' : 'Invoices and payment'}>
            <div className="bl-summary-main">
              <h3>{isPt ? 'Faturas e pagamentos' : 'Invoices & payments'}</h3>
              <p className="bl-summary-sub">{copy.noInvoices}</p>
              <p className="bl-summary-sub">{copy.noCard}</p>
            </div>
          </section>
          <p className="bl-summary-sub" role="note">{simulationEnabled ? (isPt ? 'Modo de simulação ativo somente neste Preview. Nenhuma cobrança real será feita.' : 'Simulation mode is enabled only in this Preview. No real charges will be made.') : copy.demoNotice}</p>
          {requestedPlan && requestedPlan.plan !== current && (
            <p className="bl-summary-sub" role="status">
              {isPt ? `Você selecionou o plano ${b.plans[requestedPlan.plan].name}, mas nenhuma assinatura foi alterada porque o checkout ainda não está disponível.` : `You selected the ${b.plans[requestedPlan.plan].name} plan, but no subscription was changed because checkout is not available yet.`}
            </p>
          )}
          {notice && <div className="ws-toast" role="status" aria-live="polite"><BlIcon name="check" size={15} /><span>{notice}</span></div>}
        </>
      )}
    </div>
  );
}

export default BillingView;
