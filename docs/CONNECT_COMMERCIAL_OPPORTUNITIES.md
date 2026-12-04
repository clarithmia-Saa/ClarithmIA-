# ClarithmIA Connect — Commercial Opportunities Backlog

**Status:** opportunities for future packaging and subscription design. These are not current plan entitlements, prices, or implementation commitments.

## Product principles

- Keep the core connection and secure credential lifecycle reliable for every customer.
- Enforce entitlements in the ClarithmIA application/service layer, not through paid Supabase database features.
- Make limits explicit, observable, and tenant-scoped. Never silently disconnect accounts or discard customer data when a limit is reached.
- Prefer value-based limits (volume, automation, collaboration, retention) over arbitrary restrictions on basic security or account ownership.
- Keep provider-specific API quotas and external platform restrictions separate from ClarithmIA subscription limits.

## Candidate commercial levers

| Opportunity | Potential packaging | Guardrails / product notes |
| --- | --- | --- |
| Number of connected accounts per provider and organization | Starter allowance; higher limits in Growth/Business; custom limits for Enterprise | Count active accounts, not historical disconnected records. Offer an upgrade path before blocking a new connection. |
| Total connected sources and providers | Tier-based source allowance | Avoid making a provider unavailable solely because a different provider is connected. |
| Synchronization frequency and refresh priority | Standard cadence in entry tiers; faster schedules in higher tiers | Respect each provider's rate limits; communicate expected freshness and queue delays. |
| Monthly ingestion / events / records volume | Included usage allowance plus optional overage or add-on | Meter actual accepted/persisted usage; provide usage dashboards, alerts, and hard/soft limit choices. |
| Data history and retention | Shorter default retention in lower tiers; extended history in paid tiers | Retention must be transparent and compliant; never equate disconnect with deleting history. |
| Webhook throughput and delivery guarantees | Included monthly event quota; higher throughput, retries, and delivery analytics in higher tiers | Deduplication, retry policy, and security validation remain baseline safeguards. |
| Team seats and roles | Seat limits in lower tiers; expanded collaboration and granular roles in higher tiers | Preserve organization isolation and least-privilege access in every tier. |
| Advanced analytics and reporting | Core reporting in entry tiers; advanced breakdowns, exports, and longer comparisons in premium tiers | Package value-added analytics, not basic access to a customer's own connected data. |
| Automation rules and alerts | Small rule allowance; advanced workflows and multi-step automation in higher tiers | Meter execution volume and third-party costs; make failures and run history visible. |
| API access, exports, and integrations for BI tools | API quotas and scheduled exports in higher tiers | Keep security, tenant scoping, and export auditability baseline. |
| Audit logs, SSO, compliance controls, and support SLA | Business / Enterprise add-ons | Do not paywall essential security protections; charge for administrative scale and assurance features. |
| White-label, multi-workspace, and agency management | Agency / Enterprise tier | Consider cross-workspace management, client workspaces, and delegated access as separate value propositions. |

## Suggested future plan dimensions

1. **Starter:** a small number of accounts and sources, standard sync cadence, core analytics, basic history.
2. **Growth:** more accounts, higher ingestion allowance, more frequent sync, team collaboration, extended history, exports.
3. **Business:** larger limits, automation and alerting, advanced analytics, API access, audit capabilities.
4. **Enterprise / Agency:** custom limits, multiple workspaces, SSO, advanced governance, priority support, and negotiated usage.

The names and boundaries are provisional. Do not implement fixed numerical limits or prices until usage data, provider costs, and customer research are available.

## Technical foundations to prepare

- A tenant-scoped entitlement model (plan, feature, limit, current usage, period, override).
- A centralized entitlement evaluator shared by API routes and background jobs.
- Usage meters for active accounts, ingestion, sync runs, webhook events, automation executions, seats, and storage/retention.
- Soft warnings, usage dashboards, upgrade prompts, and optional hard limits.
- Idempotent usage recording and periodic reconciliation to avoid duplicate billing events.
- Admin overrides and a documented grace-period policy.
- Provider quota tracking separate from subscription quota tracking.

## Near-term product backlog

- Finish multi-account management: list, rename, add, and disconnect each account independently.
- Add per-account connection health and last successful synchronization.
- Implement OAuth authorization and refresh-token lifecycle, starting with YouTube.
- Add provider-specific sync scheduling, rate-limit handling, and usage telemetry.
- Review commercial thresholds after real usage data exists; do not guess prices or allowances now.
