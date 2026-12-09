# ClarithmIA Central AI Engine

Status: Gemini is the sole production AI provider in the implementation branch `test/vercel-multitenant`. CI previously exposed two blocking static checks (`realData` unused and an unchecked PPTX donut palette index); both source corrections are now present. A fresh full CI result and Preview validation are still pending.

Latest CI corrections: the legacy `realData` argument is explicitly marked compatibility-only (provider routing remains Gemini-only), and the PPTX donut renderer now guards both palette and distribution-array indexing. Re-run typecheck, lint, API regression tests and build before considering this migration complete.
Working branch: `test/vercel-multitenant`.

## Product and architecture decisions

- One central engine serves Inbox, feedback details, AI Chat, Insights/Reports, Search and future modules.
- The central server-side engine routes general chat, workspace chat, individual feedback analysis and report generation exclusively through Gemini. There is no production fallback to Groq.
- Gemini uses `gemini-2.5-flash` by default; `GEMINI_MODEL` may override the model without changing provider ownership.
- Groq adapter code remains temporarily available only for isolated legacy adapter tests and must never be enabled in a deployed runtime.
- All model credentials stay in server-side runtime environment variables. Never expose provider keys to the browser. Keep provider keys out of source control, client bundles and logs.
- Development currently permits workspace feedback text to be sent to Gemini as explicitly requested for test accounts. Before production, verify the applicable Google API data-use, retention, DPA, region and compliance terms; do not assume free-tier ZDR or GDPR guarantees.
- Real feedback processing requires an authenticated workspace membership and the workspace ID is resolved by the backend, not trusted from user input.
- AI results must distinguish direct evidence, hypotheses and recommendations. Insufficient evidence must remain explicit.
- No autonomous ticket creation, reply sending, or destructive action. AI may recommend; a user with permission confirms the action.

## Current implementation

- `server/lib/ai-engine.ts`: central provider routing with Gemini as production adapter (Groq retained for isolated tests), JSON normalization, redaction of email/phone/URLs, structured analysis and evidence-grounded chat response.
- `server/functions/ai.ts`: authenticated API for provider status, per-feedback analysis and workspace chat.
- `api/index.ts`: dispatches `/api/ai` through the existing single Vercel API function.
- `src/components/AIChatView.tsx`: replaces the hardcoded delayed demo answers with workspace-backed AI chat.
- `src/components/FeedbackDetailModal.tsx`: adds an explicit action to run and persist real AI analysis.
- `tests/api/ai-engine.test.ts`: Gemini routing, structured output, redaction, token budgets and no-fallback tests.
- Inbox ticket and AI suggestion schema is retained; model recommendations can later populate `inbox_ai_suggestions`.

## Server runtime environment variables

Required:
- `GEMINI_API_KEY` — secret from Google AI Studio, configured only in server runtime environments.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` — existing server configuration.

Optional:
- `GEMINI_MODEL=gemini-2.5-flash` — model override; Gemini remains the only production provider.

Legacy Groq variables (`GROQ_API_KEY`, `GROQ_MODEL`, `AI_GROQ_*`) are not used by production routing. `AI_TEST_ALLOW_GROQ` is accepted only when `NODE_ENV=test`, for legacy adapter tests. Do not configure it in Vercel.

Do not store API keys in Git, source files, client environment variables, issues, or logs.

## Chat IA — current behavior and next validation phase

- The Chat UI restores its visible conversation from browser `sessionStorage`, scoped by the UI storage key. This is session/browser-local state, not durable server-side conversation history.
- The Chat request currently sends the latest user message and optional artifact format; it does not send prior turns as conversation context. A follow-up question therefore must not be assumed to inherit the previous AI answer unless the relevant information is independently present in workspace feedback or knowledge evidence.
- The answer is currently received as a completed HTTP response and then revealed with a client-side typewriter effect. This is visual progressive rendering, not provider/server token streaming.
- Generated CSV/XLSX/PDF artifacts are persisted through the artifact endpoint; this does not mean the chat transcript itself is durably stored.
- These limitations must be visible in internal validation notes and must be explicitly tested during the AI Studio capability phase before promising persistent multi-turn memory or real streaming.

## Important limitations and rollout notes

1. Provider API keys are not present in source control. The deployed engine requires `GEMINI_API_KEY`; without it, requests fail closed with `AI_PROVIDER_NOT_CONFIGURED`. Test fixtures use synthetic keys and mocked provider responses; no live key is required for deterministic CI.
2. Workspace Chat retrieves up to the latest 50 feedback rows for the organization. The prompt builder then applies a 24,000-character budget and includes the newest records that fit; older retrieved records may be omitted. When that happens, the context is marked incomplete and the omission is disclosed. This is not the full workspace history unless the API confirms the retrieved sample covers the total.
3. Multi-workspace accounts currently need an explicit workspace selector in the product. The current chat and feedback detail integration deliberately fail closed unless exactly one membership exists.
4. The current development decision allows workspace feedback to be processed by Gemini because only test accounts and development data are in scope. This is not a production privacy approval. Verify Google's current API terms, data retention, training use, DPA, subprocessors, regions, GDPR/LGPD coverage and pricing before production rollout.
5. Gemini is the primary and sole production provider; a rate limit or provider error is returned to the caller rather than silently switching to Groq. This avoids unexpected data sharing and inconsistent model behavior.
6. The current feedback analysis endpoint runs on demand. Bulk/queued processing, deduplication/cache, usage budgets, retention controls, deletion propagation and cross-feedback clustering remain future work.
7. The existing connector ingestion path still has a deterministic heuristic analysis stage. Do not describe all newly ingested feedback as LLM-analyzed until a bounded asynchronous ingestion design is implemented and load-tested.

## Commercial opportunities

- AI-powered feedback intelligence included in the core product, with usage visibility per workspace.
- Team-specific insight briefs (Product, Support, Engineering, Leadership).
- Evidence-linked root-cause hypotheses and recommended actions.
- Feedback clustering across channels to identify recurring problems and feature requests.
- Comparative reports across time periods and channels, with confidence and sample-size warnings.
- AI-assisted ticket drafts and response drafts with human approval.
- Provider choice and privacy controls as an enterprise trust differentiator.

## Backlog / ideas on hold
- Durable Chat conversations: server-side transcript persistence, workspace/user authorization, retention/deletion controls, and conversation list/restore.
- Multi-turn context: bounded, sanitized recent-turn context with explicit token budgets and clear handling when earlier turns are omitted.
- True streaming: incremental server/provider response streaming with cancellation, timeout handling and partial-response safety.

- Workspace-wide semantic search and related-feedback graph.
- Background analysis queue for newly ingested feedback.
- AI-generated reply drafts and tone/language adaptation.
- Ticket assignment recommendations and SLA/urgency forecasting.
- Weekly executive intelligence digest.
- Cross-source trend detection with minimum sample sizes and confidence intervals.
- Human feedback loop: accept/reject suggestions and evaluate model quality.
- Provider benchmark suite using an anonymized, multilingual ClarithmIA dataset.
- Workspace-level retention settings, consent records, redaction controls and ZDR provider profiles.
- Multi-workspace selector and explicit context switcher.

## Product phrases

- "Feedbacks que se transformam em inteligência."
- "Entenda o que seus clientes dizem. Descubra o que fazer a seguir."
- "Da voz do cliente à decisão inteligente."
- "Não apenas coletamos feedbacks. Conectamos sinais e revelamos oportunidades."
- "ClarithmIA: inteligência que transforma escuta em ação."


## Superseded historical decision — provider responsibilities (2026-11-26)

The Groq-primary/Gemini-complementary policy below is historical and was superseded on 2026-12-09 by the Gemini-primary decision documented at the top of this file. It must not be used as current implementation guidance.

The provider split is explicit and task-based; provider selection must not be an automatic fallback across privacy boundaries.

- **Groq is the operational engine** for AI Chat, on-demand feedback analysis, Inbox suggestions, ticket assistance, research interpretation and Insights. Real workspace content may be sent only when `GROQ_API_KEY` is configured, `AI_GROQ_REAL_DATA_ENABLED=true`, and `AI_GROQ_ZDR_CONFIRMED=true` after Zero Data Retention is actually enabled in the Groq Console.
- **The ClarithmIA backend owns synchronization**: fetch/receive connector records, validate their structure, normalize, deduplicate deterministically, and persist to Supabase. Neither Groq nor Gemini controls or blocks connector synchronization.
- **Gemini is complementary and post-sync only**. It is not part of ingestion, is not a fallback when Groq is rate-limited, and must not receive raw feedback, author identifiers, URLs, evidence quotations, or free-text summaries on the unpaid tier. A future post-sync reviewer may receive only a strictly allowlisted, minimized derived payload (for example sentiment/urgency/confidence signals) after persistence. If a task cannot be completed safely from that payload, skip it rather than expanding the data sent.
- Gemini's post-sync work must be asynchronous/best-effort and must never delay or roll back synchronization or Groq's primary analysis. The durable queue/orchestrator and the actual Gemini reviewer remain implementation work; do not claim automatic Gemini reviews are active until that flow is implemented and tested.
- The legacy `AI_GEMINI_REAL_DATA_ENABLED` flag must not authorize Gemini as a real-data fallback. Real-data provider routing is fail-closed to Groq only.
- Keep the single Vercel API entry point. Do not add a separate serverless function for the reviewer; route future work through the existing dispatcher and a bounded background-processing design.

### Provider/task matrix

| Task | Owner | Timing |
| --- | --- | --- |
| Connector fetch, normalize, deduplicate and persist | ClarithmIA backend | During sync |
| Chat IA and primary feedback analysis | Groq | On demand / after persistence |
| Inbox, ticket and research suggestions | Groq | On demand |
| Insights and workspace interpretation | Groq | On demand / scheduled |
| Complementary consistency review | Gemini | After persistence, asynchronous, minimized derived payload only |
| Semantic duplicate candidate review | Backend deterministic matching first; Gemini only as a later complementary reviewer | After persistence, minimized payload only |

### Explicit rollout constraint

The first implementation of this split must not turn Gemini on for real customer text. Gemini remains disabled for workspace feedback content on the free tier. A post-sync complementary reviewer is a separate capability and requires its own privacy-safe input contract, tests, quota handling and persistence strategy before activation.


## Implementation status of the provider split

- Implemented now: explicit task-routing metadata; Groq-only routing for real workspace data; tests that forbid Gemini fallback for real data, including when the legacy Gemini opt-in flag is true.
- Not yet active: automatic Groq analysis for every newly synchronized record, the asynchronous Gemini post-sync reviewer, and its durable queue. Connector code still invokes the deterministic `analyzeBatch` stage before persistence in some paths. These must be separated into ingest/persist first and AI enrichment afterward before claiming the final workflow is operational.
- Code validation is based on GitHub CI, local/API tests and isolated provider tests. Vercel deployment is intentionally outside the current operational validation workflow; do not use Preview/Production deployment state as a test prerequisite.


## Architecture decision — AI Studio (2026-11-27)

AI Studio is a ClarithmIA-owned document/rendering service, not an AI provider and not a standalone required navigation module. Groq remains the central intelligence provider. Gemini is not used by AI Studio and is never a dependency for file generation.

- Chat IA's `+` chooses the desired output format and sends that intent with the prompt.
- Reports can request exports from its already-authorized analytical snapshot.
- Both callers use the same deterministic renderer, artifact persistence and download service.
- Generated artifacts are stored in a private Supabase Storage bucket; metadata, tenant, source module, snapshot and version history are stored in `public.ai_artifacts`.
- The same artifact is visible from the Chat IA response and Reports library; no duplicated report engines.
- Renderers must not invent data, and unavailable metrics remain explicitly unavailable.
- See `docs/AI_STUDIO_ARCHITECTURE.md` for contracts, security requirements and rollout phases.
