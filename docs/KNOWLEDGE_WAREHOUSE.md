# ClarithmIA Knowledge Warehouse — Foundation

## Purpose
Build a traceable knowledge layer for the ClarithmIA assistant using free, reliable, high-value sources first. Paid, quota-constrained, or bureaucratic sources remain optional and must not become runtime dependencies.

## Knowledge domains
- **Global:** research and reusable methods available to every workspace.
- **Operational:** official documentation for platforms and integrations actually supported by ClarithmIA.
- **Tenant:** private knowledge belonging to one organization, isolated by organization membership and RLS.
- **Conversation context:** transient context assembled for an individual request; it is not a shared corpus and is not persisted as global knowledge.

## Initial source priorities
1. OpenAlex — primary discovery/index source. OpenAlex metadata is CC0; that does not grant rights to publisher PDFs.
2. Crossref — DOI and bibliographic metadata, deduplication and verification. Abstracts/full text retain their own rights.
3. Official integration documentation — only for platforms ClarithmIA actually integrates, with version and retrieval timestamps.
4. Semantic Scholar — optional discovery enrichment; never a required dependency if quotas or access friction impede collection.
5. Europe PMC — later specialist source where the topic and article license make it useful.

For every new integration/source ask: **“Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”**

## Database foundation
Migrations:
- `20261204150000_knowledge_warehouse_foundation.sql`
- `20261204160000_seed_initial_knowledge_sources.sql`
- `20261204170000_knowledge_metadata_full_text_search.sql`

Tables:
- `knowledge_sources`: provider registry, scope, trust level, licensing/reuse policy, cadence and status.
- `knowledge_documents`: stable external IDs, DOI, provenance, dates, license, content hash, version status and metadata.
- `knowledge_chunks`: deduplicated excerpts and PostgreSQL full-text search index.
- `knowledge_ingestion_runs`: service-only collection audit trail, cursors, counts and errors.

The database enforces that tenant sources/documents carry an organization ID and global/operational records do not. Documents must match their source scope and organization through a composite foreign key. Tenant reads are restricted using `private.current_user_org_ids()`. Ingestion history is not exposed to authenticated users.

## Licensing and trust
- Persist source URL, stable identifier, authors/institution, dates, language, hash, license and reuse policy.
- `metadata_only`: no abstract or full text stored.
- `abstract_allowed`: abstract may be stored; full text must remain empty.
- `full_text_allowed`: full text may be stored only after license verification.
- Do not infer article/PDF rights from the license of an index or metadata API.
- Keep a trust score from 1 to 5 and retain provenance for every chunk.

## Search and embeddings
The current retrieval baseline is PostgreSQL full-text search: weighted generated `tsvector` on bibliographic metadata, GIN index, and the service-role-only RPC `search_knowledge_evidence`. The RPC searches global/operational sources and the explicitly supplied tenant organization, ranks matches, and includes licensed chunks if/when they exist. The chat retrieval client calls this RPC and fails open: a knowledge-store outage never blocks chat.

The `vector` extension was absent in the initial inspection of both Supabase projects and remains intentionally uninstalled. Select an embedding model and vector dimension only after a Portuguese/English relevance benchmark. This avoids a premature schema lock-in and avoids paid inference dependencies.

**Historical corpus snapshot (2026-12-05, before licensed abstract chunk synchronization):** both databases contained 38 global bibliographic records (14 Crossref, 12 Europe PMC and 12 OpenAlex), with matching provider-level content fingerprints after reconciliation. At that point there were zero chunks, zero embeddings, zero stored abstracts and zero full-text records. This is a historical baseline and is superseded by the later scheduler and chunk-generation records below; it must not be read as the current corpus count.

## Operations
- Ingestion runs separately from chat requests.
- Incremental sync uses source cursors, ETag/Last-Modified where available, content hashes, bounded batches, backoff and 429 handling.
- Never store API secrets in source config or documents.
- Failed ingestion must not interrupt chat.
- No additional Vercel Serverless Function is introduced by this foundation; the endpoint remains inside the centralized API dispatcher.
- Apply schema migrations to the test project first and the primary project nearly simultaneously; verify both. Migration-history timestamp differences are not normalized.
- Keep the two projects synchronized in functional schema and seed content.

## Verified implementation status (2026-12-04)
- OpenAlex and Crossref are registered as global metadata-only sources in both Supabase projects.
- The metadata full-text migration was applied successfully to test project `gzxvyfhaxeyurdkqdqwm` and primary project `tawvmtfqvcniaoqovpzq`.
- Verification confirmed the generated search column, GIN index and RPC exist in both databases; a live RPC query for “customer satisfaction” returned the same OpenAlex bibliographic title in both.
- The server retrieval client now calls the ranked RPC and passes the tenant organization ID. A regression test covers RPC use, scope conditions and service-role-only grants.
- The commit that introduced the RPC and retrieval client: `77fa6ed` and `0ecd355`; test coverage: `9d17bd0`.
- No vector extension, embeddings, chunks, or full-text ingestion had been enabled at that historical point. No Groq routing/provider code was modified in this workstream.

## Follow-up implementation
1. Confirm CI and Production deployment pass for the primary-first OIDC snapshot scheduler.
2. Perform a controlled manual dispatch from `main`; verify primary collection independently, then confirm best-effort test snapshot replication and database parity.
3. Monitor scheduler runs for primary failures separately from test replication warnings.
4. Implement chunk generation only for sources/content whose license explicitly permits it; do not turn bibliographic metadata into invented excerpts.
5. Benchmark open multilingual embedding models in PT/EN before enabling vector support.
6. Add hybrid semantic + lexical retrieval only after benchmark and vector support validation in both projects.
7. Connect official integration documentation sources after inventorying the integrations actually enabled.
8. Add ingestion health monitoring and freshness checks.

## Commercial opportunities to evaluate (not committed product promises)
- **Evidence-backed insight:** offer a traceable “why this insight?” trail with bibliographic references and source freshness.
- **Industry/role playbooks:** curated, licensed operational guidance for support, creators, product and customer experience teams.
- **Workspace knowledge layer:** tenant-private policies, manuals and approved internal documents searchable alongside public methods, with strict separation.
- **Knowledge freshness indicator:** distinguish current official guidance, dated research and unverified material.

## Pending ideas
- Portuguese/English relevance benchmark with a small human-reviewed query set and metrics (precision@k / nDCG@k).
- Source quality score combining authority, recency, relevance, license clarity and retrieval success.
- Explicit UI note when a result is metadata-only and no abstract/full text was read.
- Automated source pause when repeated 429/5xx or stale data exceeds thresholds.
- Per-tenant knowledge upload with malware/type validation, ownership checks and retention controls.

## Product phrases
- “Insights com evidências. Decisões com contexto.”
- “Do feedback à inteligência — com fontes que você pode conferir.”
- “Conhecimento confiável, separado por contexto e conectado ao que importa.”

## Incremental scheduling and GitHub OIDC update (2026-12-04)

The collector reads `next_check_at` and skips each active provider whose scheduled check is still in the future. Sources with a null schedule remain immediately eligible; overdue sources proceed through the existing metadata-only ingestion path. The response distinguishes `not_due`, `not_ready`, `not_configured`, and deadline-deferred providers, and increments the skipped count for not-yet-due sources. A source is `not_due` only after at least one successful ingestion (`last_success_at` is present); a source waiting for retry without any successful history is `not_ready` and must block promotion.

A recurring GitHub Actions workflow now exists at `.github/workflows/knowledge-scheduler.yml` on the test branch. It is configured for every six hours at minute 17, and for manual dispatch. It serializes executions and runs test first; the primary request is reached only after the test response reports valid provider outcomes (`succeeded` or `not_due`). It targets the isolated Preview alias and the Production project domain separately, so each invocation uses that deployment's own Supabase environment variables.

The endpoint remains within the centralized `api/index.ts` dispatcher; no Vercel Serverless Function was added. The scheduler authenticates using a short-lived GitHub Actions OIDC token. The server verifies the JWT signature against GitHub's JWKS and pins issuer, audience, repository, owner, branch, workflow path and event. Existing internal API-key authentication remains available for controlled manual calls. GitHub does not receive the Supabase service-role key.

**Activation boundary:** The scheduler workflow is merged to `main`, and its first controlled manual run (#4) completed successfully on 2026-12-05. GitHub Actions authenticated with OIDC, called the isolated Preview/test endpoint first, passed the test gate, and then called Production. At that time Crossref and Europe PMC returned `not_due`, OpenAlex was `not_configured`, and both databases reported zero inserts; this verified the orchestration and authentication, not a fresh collection. The six-hour cron (minute 17) remains enabled. Production is only reached after the test gate passes. The Preview call depends on the existing `VERCEL_AUTOMATION_BYPASS_SECRET`; the workflow fails closed if it is missing. No secrets were displayed or sent to GitHub Actions.

**Data quality limitation:** OpenAlex and Crossref currently contribute bibliographic metadata only. We still need abstracts/full-text rights review and chunk ingestion before describing the warehouse as a substantive evidence corpus. The integration acceptance question remains: “Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”

## Scheduler diagnostics correction (2026-12-04)
- The ingestion response now includes an explicit deferred-provider count and sanitized provider status/error codes (HTTP class, upstream HTTP status and retryability); it does not log raw upstream messages, tokens, credentials, response bodies, or source URLs.
- The GitHub workflow prints the test/primary provider status summary before applying the gate. Unknown statuses, provider failures, and `deferred_deadline` remain failures; only configured providers with `succeeded` or `not_due` permit progression.
- A failed test gate still prevents the primary database step from running. This is intentional: a deadline-deferred provider is not treated as a successful collection.
- The collector retains its existing 8-second request deadline and sequential provider processing. This correction improves diagnosis and safe gating without increasing serverless duration or concurrency; provider parallelization is a separate optimization requiring its own bounded-request and shared-storage review.

## Retry safety gate correction (2026-12-04)

A future `next_check_at` is not, by itself, evidence that a provider is healthy: it can be a backoff timestamp written after a failed first collection. The collector now reads `last_success_at` from the source registry. Future-scheduled providers with a prior success return `not_due`; providers with no successful ingestion history return `not_ready`. The scheduler recognizes and prints `not_ready` but does not accept it in the test-to-primary gate. This prevents a failed first attempt from being mistaken for a healthy, merely not-due source during its retry delay.

## Latest-attempt retry gate correction (2026-12-04)

A prior successful ingestion alone is not enough to classify a future-scheduled source as healthy: a later failed refresh may have written a retry timestamp while leaving the historical `last_success_at` intact. The collector now compares `last_checked_at` with `last_success_at`. A future-scheduled source is `not_due` only when its latest recorded attempt is not newer than its latest success; otherwise it is `not_ready` (with `latest_ingestion_failed` when a previous success exists). The existing test-to-primary gate already rejects `not_ready`, so a failed refresh cannot be hidden by a historical success.

## Alternative academic source and provider resilience (2026-12-05)

- Europe PMC is being added as a free public API source for biomedical and life-sciences literature. It is a specialist complement, not a universal replacement for OpenAlex: coverage is concentrated in biomedical domains.
- The collector stores bibliographic metadata only. Open-access flags and PMCID are provenance hints, not automatic permission to store article full text; record-level license review remains mandatory.
- OpenAlex authentication uses `Authorization: Bearer $OPENALEX_API_KEY`; the key is never placed in a URL, browser bundle, GitHub Actions secret, or source control. A paused provider is reported explicitly. OpenAlex is mandatory for the current test-to-primary gate and must return `succeeded` or `not_due`; intentionally paused optional providers may be excluded from the configured-provider check.
- HTTP 429/5xx failures now honor a valid `Retry-After` header (seconds or HTTP date), bounded between one minute and 24 hours. When the provider omits or supplies an invalid value, the existing six-hour retry fallback remains.
- OpenAlex remains paused after earlier HTTP 429 responses. The collector now supports the free `OPENALEX_API_KEY` as a server-only Bearer credential; keep the source paused until a verified key is installed in Vercel Preview and Production, then run a low-volume test-first validation. A free key raises the documented daily API budget to $1/day and does not imply unlimited use. Crossref and Europe PMC remain active.
- OpenAIRE is registered but paused as a catalogued candidate; it is not collector-enabled because its aggregated record-level reuse rights and response contract were not sufficiently validated for this implementation.
- Integration acceptance question: **“Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”** Europe PMC meets the usefulness test for biomedical research, but not as a global all-domain source.

## License-gated Europe PMC abstract enrichment (2026-12-05)

- Europe PMC requests the `core` result shape to obtain the abstract and record-level license metadata.
- Abstracts are persisted only when the returned license is explicitly CC0 or a recognized CC BY version (2.0, 2.5, 3.0 or 4.0). Unknown licenses and NC/ND/SA variants remain `metadata_only`; no open-access flag or PMCID is treated as permission.
- The stored license string and policy are attached to each document. Abstracts are capped at 20,000 characters, included in the document content hash, and counted in ingestion summaries.
- Full text remains null for every provider. Existing OpenAlex and Crossref records remain metadata-only.
- This is a conservative commercial-reuse allowlist, not a legal determination. License metadata must be present and explicit per record.
- No additional Vercel function, provider request fan-out, or paid dependency was added.

## Abstract license and refresh safeguards (2026-12-05)

- Europe PMC abstract reuse policy is centralized in `server/lib/knowledge-license.ts` and uses an explicit allowlist: CC0/CC0 1.0 and CC BY 2.0, 2.5, 3.0 or 4.0. Missing, unknown, NC, ND, SA and unrecognized versions remain metadata-only.
- The allowlist is deliberately conservative and is not a legal opinion. No abstract is stored based solely on an open-access flag or PMCID.
- On refresh, a previously stored abstract is retained only when its stored license evidence is complete and independently passes the same allowlist, and the new provider response omits its license/abstract. A newly supplied restrictive or unknown license overrides the old record and the abstract is cleared.
- The abstract preservation helper recalculates the content hash and marks preserved content in provenance metadata. Full text remains disabled.
- Behavioral tests cover allowed/rejected license families, missing license, preservation of previously licensed abstracts, restrictive-license revocation, and incomplete prior license evidence.
- The collector still performs a bounded existing-document lookup before upsert. No new Vercel function, database migration, paid dependency, or provider fan-out was added.

## Scheduler recovery and data-parity verification (2026-12-05)

- Historical behavior before the primary-authoritative scheduler: the workflow required OpenAlex to return `succeeded` or `not_due` in test before calling Production. That gate was subsequently replaced because Production is now authoritative.
- Database run records confirm OpenAlex succeeded in test at 15:04:57 UTC and primary at 15:05:01 UTC: 12 records seen, 11 inserted, 1 updated and zero errors in each database. The source has a successful timestamp in both projects.
- A historical scheduler run before this gate correction did call Production while OpenAlex was paused. It is retained as a historical failure mode; do not use that run as proof of the corrected gate.
- A parity check found that Crossref's independent search responses had drifted between projects: each held a different 13th DOI. Both records were preserved and copied to the other project. Test and primary now hold the same 14 Crossref records, 12 Europe PMC records and 12 OpenAlex records. Provider-level content fingerprints match.
- This mismatch motivated the primary-authoritative snapshot replication documented below. The former independent upstream searches are no longer part of the scheduler's test synchronization path.
- Europe PMC returned no abstracts eligible for the explicit reuse allowlist in the latest verified corpus; all 38 documents remain metadata_only. This is not a license bypass or ingestion failure. Chunk creation and embeddings remain pending.

## Primary-authoritative snapshot replication (2026-12-05)

- The scheduler order is now Production first (`https://clarithm-ia.vercel.app/api/knowledge/ingest`), followed by a best-effort replication request to the protected test deployment. The GitHub OIDC JWT is passed both as the application Bearer identity and as Vercel's `x-vercel-trusted-oidc-idp-token` Deployment Protection header. The required external Trusted Sources rule must be verified in Vercel Settings → Deployment Protection; project metadata/API reads do not expose enough information to prove that this rule is active. Restrict it to the exact GitHub repository, `main` scheduler workflow, audience, and `schedule`/`workflow_dispatch` events, with access only to Preview. If the rule is absent, the optional `VERCEL_AUTOMATION_BYPASS_SECRET` header is the fallback when configured. The test step runs only after primary collection and validation succeeds; its failures are warnings and do not reverse primary success.
- The primary endpoint can return a versioned snapshot (version 1) containing the complete global provider records and schedule state. Snapshot output is bounded to 500 documents and 450 KiB; invalid/oversized snapshots fail the primary workflow before replication.
- Snapshot creation refuses to proceed unless all three expected global providers are present in the primary registry, preventing an incomplete snapshot from superseding valid test records. The test endpoint accepts only the internal scheduler authentication, validates provider/document identities, HTTPS URLs, duplicate IDs, and the Europe PMC CC0/CC BY abstract allowlist. It batches upserts, marks test-only records as `superseded`, and mirrors primary source status and schedule timestamps.
- No test-side provider search is performed during replication. This prevents independent upstream ranking changes from creating new content drift. The primary database remains authoritative; the next scheduled run retries test replication if it previously failed.
- CI and deployment verification are required before claiming the new flow operational. No new serverless function or database migration was introduced.

## Reusable-content discovery refinement (2026-12-05)

- Europe PMC discovery now combines the existing patient-experience topic query with an upstream license filter for CC BY and CC0, and requests up to 20 candidates per scheduled collection instead of 12. The collector still independently validates the returned license against the explicit CC0/CC BY allowlist before storing any abstract; an upstream filter is a relevance optimization, not license evidence.
- Abstracts remain capped, full text remains disabled, and records with missing, unknown, or restrictive licenses remain metadata-only. No additional provider, Vercel function, database migration, paid dependency, or provider fan-out was added.
- Integration quality check: this source contributes reusable research evidence about patient experience and satisfaction, but it is not itself a customer-feedback intake channel. The product must still assess each actual feedback-source integration by asking: “Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”

## License-gated abstract chunk generation (2026-12-05)

- The existing ingestion endpoint now rebuilds knowledge_chunks for Europe PMC documents after each successful document upsert and during primary-to-test snapshot replication.
- Only a stored abstract with reuse_policy=abstract_allowed and a license independently accepted by the explicit CC0/CC BY allowlist is chunked. Metadata-only records, missing licenses, and restrictive/unknown licenses produce no chunks.
- Abstracts are normalized and split into overlapping segments of up to 1,200 characters, 160-character overlap, and at most 20 chunks per abstract. Each chunk retains provider, external document ID, license, reuse policy and document content hash provenance.
- Chunk rebuild upserts the replacement chunks first and only then removes obsolete chunk indexes. This ordering preserves the last valid evidence if insertion fails, while still removing stale chunks when a refreshed or replicated record loses reuse eligibility.
- The primary collector and test snapshot replication use the same helper, so test chunks are derived from the authoritative primary snapshot rather than independently generated.
- No schema migration, new table, embedding/vector dependency, paid service, or additional Vercel function was introduced. Chunking runs inside the existing ingestion request and is bounded by existing document and request limits.
- Limitation: only Europe PMC abstracts are eligible in this iteration; OpenAlex and Crossref remain metadata-only. Chunk generation does not imply that any new abstracts were actually found; the corpus must be rechecked after the next successful collection.

## Controlled manual refresh (2026-12-05)

- The scheduler's manual dispatch exposes an optional `force_refresh` boolean, defaulting to false. The recurring six-hour schedule always sends `forceRefresh: false` and continues honoring each provider's `next_check_at`.
- When an operator explicitly enables the manual input, the primary collector may bypass `next_check_at` for active providers only. Paused providers remain paused; the override does not change provider status, interval configuration, retry history, license checks, or the primary-authoritative replication flow.
- The force flag is emitted by the pinned `main` workflow only for `workflow_dispatch`; the normal scheduled path cannot request it. Provider-level request deadlines, existing retry/backoff handling, and Europe PMC's explicit CC0/CC BY allowlist remain in force.
- This is an operational refresh control, not a license override or a guarantee that a provider will return reusable abstracts. Every run must still verify provider outcomes and database parity.

## Retirada temporária da dependência operacional da Vercel (2026-12-05)

- A automação baseada em `deployment_status` e endpoints HTTP da Vercel foi desativada no workflow atual. A seção anterior permanece apenas como histórico da implementação que foi substituída.
- O Knowledge Warehouse agora é executado diretamente pelo GitHub Actions, via `scripts/knowledge-warehouse-runner.ts`, reutilizando o handler existente e mantendo o cron de seis em seis horas e o disparo manual.
- A Vercel permanece como hospedagem do site; não participa da coleta nem da replicação nesta fase.

## Validação do runner direto e execução agendada #12 (2026-12-05)

- O commit `d3e8cd0` corrigiu a expressão de `FORCE_REFRESH`: ela só pode ser verdadeira em `workflow_dispatch` quando `inputs.force_refresh == true`. O cron não consegue ativar atualização forçada.
- A execução agendada #12 concluiu com `success` no job de coleta, snapshot e replicação. O log confirmou `FORCE_REFRESH: false`, e os três provedores retornaram `not_due`; portanto, não houve chamadas de coleta upstream desnecessárias nessa execução.
- O snapshot do banco principal reportou 56 documentos: 12 OpenAlex, 14 Crossref e 30 Europe PMC.
- A replicação no banco de teste reportou 56 documentos, com 12 OpenAlex, 14 Crossref e 30 Europe PMC. A sincronização de chunks licenciados reportou 30 documentos Europe PMC e 35 chunks.
- O runner validou contagens por provedor e total (`replicationCountsValidated: true`). Isso confirma a execução e a replicação reportada pelo handler, mas **não comprova paridade integral registro a registro, hash a hash ou chunk a chunk**; não houve leitura independente dos dois bancos nesta execução.
- Link da execução: https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/47566477778


## Correção de lint na serialização dos chunks (2026-12-05)

- O CI do commit `be8f593` interrompeu a validação no lint, antes dos typechecks: a variável `_documentId` da desestruturação era considerada não utilizada.
- O código foi ajustado para remover `document_id` por filtragem das entradas do objeto, mantendo todos os demais campos do chunk e adicionando `external_id` como identidade entre projetos.
- Commit corretivo: `43fa88e`.
- A correção remove o erro de lint identificado; o CI completo e a execução operacional de paridade ainda precisam ser confirmados.

## Ajuste de tipagem na validação de paridade (2026-12-05)

- O primeiro CI após a implementação da comparação determinística falhou no typecheck de `server/functions/knowledge-ingest.ts`: a propriedade `document_id` não era reconhecida após a inferência do objeto de chunk.
- A correção substituiu a mutação com `delete item.document_id` por desestruturação (`document_id` separado de `chunkData`), preservando os campos do chunk sem o vínculo interno do banco.
- Commit corretivo: `df87412`.
- A execução CI posterior e o workflow operacional de coleta/replicação ainda precisam ser verificados. Até lá, a comparação integral permanece implementada, mas não operacionalmente validada.

## Validação determinística de paridade (2026-12-05)

- O snapshot versionado do handler agora inclui os campos integrais de documentos globais não superseded, estado de cada fonte e chunks associados. IDs internos de documentos e fontes não são usados como identidade entre projetos; chunks são relacionados por provedor + external_id + chunk_index.
- Após replicar o snapshot principal para teste, o runner obtém um segundo snapshot diretamente do banco de teste e compara representações canônicas ordenadas por provedor.
- A comparação SHA-256 abrange conteúdo/metadados dos documentos, hashes, status, licença e política de reutilização, além de conteúdo, idioma, contagem de tokens, hash e proveniência dos chunks e estado/cadência das fontes.
- A comparação não depende apenas de contagens. Qualquer diferença, snapshot incompleto, chunk órfão ou limite excedido faz o job falhar; o runner não anuncia paridade.
- Limites atuais: até 500 documentos e 10.000 chunks por snapshot; nenhum service-role key é impresso. O processo continua no GitHub Actions e não adiciona função Vercel nem migração.
- Commits: `de07ee8` (snapshot de chunks) e `69ea753` (comparação de paridade no runner).
- **Validação operacional concluída:** o workflow [Knowledge Warehouse Scheduler #16](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/47592293654) concluiu com `success` em 2026-12-06 no commit `73c8f1d`. O runner confirmou `contentParityValidated: true` após leitura independente do snapshot replicado em TEST. Os hashes SHA-256 coincidiram por provedor: OpenAlex (12 documentos, 0 chunks), Crossref (14 documentos, 0 chunks) e Europe PMC (30 documentos, 35 chunks). A execução também confirmou 56 documentos totais e os três provedores `not_due` na coleta primária; portanto, essa rodada validou a replicação/paridade sem forçar chamadas upstream.


## Correção de destino no CI de RLS (2026-12-05)

- Durante a validação do CI, foi identificado que a etapa de autenticação dos usuários de teste comparava `SUPABASE_TEST_URL` com um hostname incorreto (`gzxvyfhaxeyurdkqdvwm.supabase.co`), diferente do projeto de teste documentado.
- O hostname foi corrigido para `gzxvyfhaxeyurdkqdqwm.supabase.co`, correspondente ao projeto `gzxvyfhaxeyurdkqdqwm`.
- Commit: `9c7ea9b`.
- O erro afetava a guarda de segurança do job de CI, que rejeitaria a URL correta antes dos testes RLS. Não alterou dados, credenciais ou configuração de nenhum banco.
- A execução do CI que já estava em andamento usa o commit anterior; a validação completa deve ser confirmada na execução disparada pelo commit corretivo.

## Relevance quality phase — bilingual benchmark (2026-12-06)

- Added `scripts/knowledge-relevance-benchmark.ts` and the `npm run benchmark:knowledge` command on `main`.
- The benchmark exercises the existing production retrieval client against a selected Supabase project, with Portuguese and English query cases and title-level provisional relevance grades.
- Reports Precision@5, Recall@5, MRR, nDCG@5, result counts and top-ranked titles, split by language. It does not write to the database and does not add dependencies, schema, Vercel functions or provider calls.
- Run locally with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set for the TEST project; optionally set `KNOWLEDGE_BENCHMARK_PROJECT=test`. Do not place credentials in source control or Actions logs. The organization ID can be supplied via `KNOWLEDGE_BENCHMARK_ORGANIZATION_ID` when tenant-scope behavior is being evaluated.
- Initial direct TEST-project SQL probes showed exact English lexical matches for broad terms such as `customer experience`, `customer journey`, `patient experience`, and `patient feedback`. Natural Portuguese queries such as `experiência cliente`, `satisfação cliente`, and `qualidade hospitalar` returned no results despite related English-language records existing. Multi-term English queries can also return zero when their terms do not co-occur in indexed metadata/chunks.
- This is an initial diagnostic, not a final score: the relevance labels are provisional, title-level, and must be reviewed against the corpus; the current corpus is English-dominant and has sparse abstracts. Empty retrieval may reflect missing Portuguese coverage, query normalization, or lexical ranking—not only a need for embeddings.
- Next: run the benchmark locally against TEST, review/adjust relevance judgments, inspect per-query failures, then repeat against PRIMARY and compare functional results. Only after that decide whether to improve lexical normalization/query expansion, enrich source coverage, or test a free multilingual embedding model and hybrid retrieval.
- Do not enable `vector`, add an embedding dimension, introduce paid inference, or change production retrieval behavior until the benchmark establishes a measurable benefit and both databases can be kept functionally aligned.

### Controlled retrieval probe results — TEST and PRIMARY (2026-12-06)

The same read-only RPC probe was executed against both configured Supabase projects. For all eight query cases, result counts, ordering, titles, providers and relevance scores matched between TEST and PRIMARY:

| Query | TEST / PRIMARY results | Observation |
|---|---:|---|
| `customer experience` | 5 | Relevant first three; last two are generic Crossref records titled “Customer Experience” |
| `customer journey` | 2 | Both results are on-topic |
| `patient experience` | 5 | Relevant mix, but includes broad clinical topics |
| `patient feedback` | 4 | First result directly relevant; following results less direct |
| `experiência cliente` | 0 | Portuguese terms do not match English-indexed corpus |
| `como medir a experiência e satisfação do cliente` | 0 | No cross-language recall |
| `satisfação pacientes qualidade serviços hospitalares` | 0 | No cross-language recall |
| `feedback pacientes plataformas digitais` | 0 | No cross-language recall |

Interpretation:
- Functional retrieval parity between TEST and PRIMARY was confirmed for this probe set; this is not a claim of byte-for-byte database identity.
- The current PostgreSQL query uses `websearch_to_tsquery('simple', ...)`, which requires all unquoted query terms to match. The application also strips stop words and sends up to eight remaining terms. This explains why longer natural-language queries are brittle and why Portuguese cannot retrieve semantically equivalent English records.
- English retrieval is not uniformly high quality: generic/duplicate Crossref titles occupy result slots, while some broad clinical matches are only weakly relevant.
- This is sufficient evidence to prioritize query handling and multilingual retrieval quality, but not yet sufficient to choose embeddings. The benchmark's human relevance judgments remain provisional and the script still requires an actual CI pass plus a credentialed local execution to publish valid Precision@5/Recall@5/MRR/nDCG@5 scores.
- Do not change the RPC's matching semantics or add embeddings in this diagnostic update. Next evaluate safe lexical improvements (phrase handling, OR/AND strategy, query simplification and Portuguese-English query expansion) against the same reviewed cases; then compare with a small free multilingual embedding/hybrid prototype only if lexical improvements fail agreed relevance targets.

### Benchmark implementation review and query-operator experiment (2026-12-06)

- The CI runs for commits `9cc1c65` and `78779d1` were cancelled while dependency installation was in progress; no lint, typecheck, API tests or build result was produced by those attempts. A later run for `9bc387b` is queued/in progress and must be checked before claiming validation.
- The benchmark title matching now normalizes Unicode accents, case and punctuation, and reports expected relevant titles not found in the returned set. This prevents punctuation-only differences (for example a trailing period) from falsely reducing relevance metrics. The TypeScript server config also had a duplicate runner include removed.
- A read-only probe of the exact nine benchmark queries against TEST returned: 8, 2, 1, 1, 4, 0, 0, 0, 0 results respectively (English cases first, then Portuguese cases). Thus 4/4 Portuguese queries returned zero, while English long-form AND queries also under-retrieve (e.g. one result for the four-term patient satisfaction query).
- The database uses the `simple` text-search configuration, which does not perform Portuguese/English stemming or translation. The RPC uses `websearch_to_tsquery`; a multiword query is effectively conjunctive. This is a confirmed mechanism behind the observed zero-result queries, not a mere assumption about language detection.
- A diagnostic OR-query experiment increased matching/rank coverage but did not establish a safe relevance improvement: OR can broaden recall while admitting unrelated records. It was not deployed and the RPC remains unchanged.
- Corpus inspection found multiple Crossref records with near-identical generic titles such as “Customer Experience”, no abstract and no chunks. These occupy ranking slots for broad queries. They are not automatically deleted because different DOI records may represent distinct publications; deduplication by normalized title alone would be unsafe.
- Next controlled work: complete a reviewed relevance set; compare AND baseline with a bounded OR fallback and a small explicit PT→EN query-expansion dictionary on the exact same cases; report precision and recall together. Only deploy a query strategy if precision does not materially regress and both projects can be kept functionally synchronized. No vector extension or paid inference is justified by the current evidence.

### Corpus refresh and benchmark metric safeguards (2026-12-06)

A fresh read-only count of active global records on TEST and PRIMARY returned identical provider totals:

| Provider | Documents | Abstracts | Documents with chunks | Chunks |
|---|---:|---:|---:|---:|
| OpenAlex | 12 | 0 | 0 | 0 |
| Crossref | 14 | 0 | 0 | 0 |
| Europe PMC | 49 | 35 | 16 | 35 |
| **Total** | **75** | **35** | **16** | **35** |

The previous scheduler snapshot of 56 documents is historical; the current read-only database count is 75 in each project. All 35 stored abstracts are English (language='en'); no Portuguese documents were found. Only 16 Europe PMC documents currently have chunks; some stored abstracts are not chunked because eligibility and chunk creation are separately gated. Both databases matched on provider/status/scope counts, abstract counts and chunk counts.

The benchmark was hardened further:
- Retrieval results are deduplicated before calculating top-k metrics, using DOI where available and normalized title otherwise. This prevents repeated Crossref or Europe PMC records from inflating precision/recall.
- The relevant-title denominator is deduplicated by normalized title, so Recall@5 cannot exceed 1 because two judgments differ only by punctuation/case.
- The script now has an explicit result type for strict TypeScript compilation.
- CI on commit 06ad0fbd passed install, dependency audit, lint, frontend typecheck and Vercel-source typecheck, then failed in server typecheck due to implicit any[] for benchmark results. Fixed with explicit BenchmarkResult[] in commit cba96e5; added duplicate-safe metrics in d5c2e60.
- CI run 47597131746 validates cba96e5; run 47597232877 validates the latest d5c2e60. The latter must finish successfully before this phase's code validation is called green.
- The benchmark remains read-only and the retrieval RPC remains unchanged. PT→EN expansion is an offline diagnostic only; it is not active in user-facing search.

### Benchmark normalization defect found and fixed (2026-12-06)

- Although CI run 47597309320 passed on commit 1556a68, a manual source review found that the regular-expression literals in normalizeTitle had doubled backslashes. TypeScript accepted the expressions, but Unicode combining marks, punctuation and whitespace were not normalized as intended.
- Fixed in commit a03ad5f. The expressions now use actual Unicode property/combining-mark classes, and the script performs a startup self-check with an accented Portuguese title and punctuation.
- The CI run for a03ad5f is 47597762732. Until it passes, the benchmark implementation is not considered fully validated.
- This correction changes only benchmark evaluation code; it does not modify the production retrieval RPC, corpus, database schema, ingestion, or user-facing search.
- The earlier CI success validates the repository state at 1556a68, not the corrected benchmark commit. A local credentialed benchmark run is still required to publish relevance metrics; the direct SQL probes remain diagnostic observations, not substitutes for the full benchmark.

### Benchmark CI passed and bilingual diagnostic confirmed (2026-12-06)

- CI run [47645785060](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/47645785060) completed successfully on commit 58a8cb2. Install, dependency audit, lint, all typechecks, API tests, RLS tests, build, TEST benchmark, PRIMARY benchmark and final parity comparison all passed.
- Benchmark output matched exactly across TEST and PRIMARY. Per-language macro averages:
  - PT (4 queries): Precision@5 0, Recall@5 0, MRR 0, nDCG@5 0, zero-result queries 4.
  - EN (5 queries): Precision@5 0.36, Recall@5 0.5367, MRR 1, nDCG@5 0.7363, zero-result queries 0.
- These are provisional title-level judgments and a small nine-query set; do not treat them as a release-quality score. They are sufficient to prove the current PT retrieval failure on this set, not to claim broad language performance.
- Vercel preflight in the same build reported 1/12 API functions; no additional function was added.
- A follow-up read-only query used separate document and chunk counts (no one-to-many join inflation). TEST and PRIMARY both returned 56 active global documents: OpenAlex 12 (0 abstracts, 0 chunks), Crossref 14 (0 abstracts, 0 chunks), Europe PMC 30 (16 abstracts, 16 documents with chunks, 35 chunks). The earlier 75-document snapshot was inflated by a join and is withdrawn; use 56 as the verified current count.
- A bounded synonym-group SQL experiment was run read-only on both databases and produced identical candidate sets. It found useful PT→EN candidates for customer journey (2), digital patient feedback (3), patient quality (11), and measurement (1), but a broader customer-experience mapping returned 26 candidates, many weak or generic Crossref titles. This shows that concept-grouped expansion can recover candidates, but naïve OR or broad synonym groups cause noise.
- No production RPC, application retrieval behavior, schema, data, or ingestion logic was changed by these experiments.
- Next: turn the promising PT→EN mappings into an offline benchmark variant with explicit reviewed query-to-concept groups; calculate Precision@5/Recall@5/nDCG@5 against the existing judgments and compare with strict baseline. Only consider a bounded fallback if precision remains acceptable. Do not deploy generic OR expansion. Add a stronger corpus-quality rule for generic metadata-only titles only after verifying DOI/source provenance; do not delete distinct DOI records based on title alone.

### Bounded Portuguese-to-English concept-group experiment (read-only, 2026-12-06)

- Tested four explicit concept-group queries against TEST and PRIMARY using to_tsquery('simple', ...) with synonyms grouped by OR inside a concept and concept groups required by AND. This is a diagnostic SQL experiment only; no RPC or application code was changed.
- The exact same top-five candidate sets and scores were returned by both databases.
- Candidate top-five results by query:
  - Customer measurement: 1 result; Towards a Better Measure of Customer Experience (directly relevant).
  - Patient quality: 5 results; included the cross-sectional hospital support-services study and the phlebotomy/lab patient-experience study, but also weaker service/patient-experience matches.
  - Digital patient feedback: 3 results; the national digital health platforms/patient-generated feedback paper ranked first, with two weaker candidates.
  - Customer journey: 2 results; both judged relevant.
- Against the existing provisional title-level judgments, these top-five lists yield macro Precision@5 0.30, Recall@5 0.625, and MRR 0.8125 across these four PT queries (nDCG not promoted because the relevance judgments are still provisional and should be reviewed). The strict baseline was 0 for all four. This is a promising diagnostic improvement, not yet a production-quality evaluation.
- Important limitation: the concept groups are hand-authored English equivalents for the current four Portuguese benchmark cases. This is not automatic translation, broad multilingual support, nor a validated user-facing behavior. Some candidates in patient quality are weak; precision must be reviewed before rollout.
- Decision: retain strict production retrieval unchanged. Next create a deterministic, offline query-expansion evaluation harness with these concept groups and expand the reviewed test set beyond four PT queries. Compare per-query top-five results, precision, recall, MRR and nDCG. Do not enable a general OR fallback or embeddings until this reviewed evaluation confirms acceptable precision and both databases stay aligned.


### Replicação diagnóstica adicional de expansão lexical (2026-12-06)

- Uma segunda execução read-only foi feita diretamente no SQL de TEST e PRIMARY, usando quatro grupos explícitos de conceitos com `to_tsquery('simple', ...)`. As duas bases devolveram as mesmas listas, títulos, posições e pontuações.
- Esta replicação usa expressões de consulta documentadas abaixo e **não deve ser confundida com a experiência anterior**: as expressões exatas do experimento anterior não estavam versionadas como artefato executável, portanto não é possível afirmar que esta é uma reprodução byte-a-byte.
- Consultas avaliadas:
  - Customer measurement: `(customer|client) & (experience|satisfaction) & (measure|measurement|metric)` → 1 candidato.
  - Patient quality: `patient & (satisfaction|experience) & (hospital|healthcare|service)` → 8 candidatos verificados no top 8; a primeira referência julgada no conjunto atual apareceu na posição 5, e as posições 1–4 são correspondências temáticas mais fracas.
  - Digital feedback: `patient & (feedback|comment|survey) & (digital|platform|online)` → 3 candidatos; o artigo de feedback em plataformas digitais ficou em primeiro.
  - Customer journey: `(customer|client) & (journey|touchpoint) & (experience|digital|online)` → 2 candidatos; ambos correspondem aos julgamentos relevantes atuais.
- A consulta de qualidade hospitalar mostra que coocorrência lexical e pontuação FTS não equivalem a relevância: os dois primeiros resultados tratam de melhoria de serviço/experiência, mas não são necessariamente estudos sobre qualidade hospitalar; há ainda um estudo sobre fisioterapia em centro de lazer no topo. Isso reforça que expansão não pode ser ativada apenas porque aumentou a quantidade de candidatos.
- Não foram publicados novos valores agregados de Precision/Recall/MRR para esta replicação, pois as expressões não são idênticas ao experimento anterior e os julgamentos continuam provisórios. A saída detalhada deve ser preservada/revisada antes de calcular um score de release.
- A função `search_knowledge_evidence(text,text,integer)` foi inspecionada nos dois bancos e sua definição é idêntica: usa `websearch_to_tsquery('simple', ...)`, exige correspondência FTS em documento ou chunk e ordena por `ts_rank_cd` e data. Nenhuma função, RPC, schema, corpus ou comportamento de produção foi alterado.
- Contagens atuais reconsultadas: 56 documentos ativos em TEST e 56 em PRIMARY.
- Próxima ação: versionar as expressões exatas e os resultados esperados em um harness offline antes de promover qualquer métrica de expansão para CI; ampliar julgamentos e revisar falsos positivos de qualidade hospitalar.


### Harness SQL versionado para diagnóstico lexical (2026-12-06)

- Adicionado `scripts/knowledge-lexical-expansion-diagnostic.sql` no commit `177ca13`.
- O arquivo contém as quatro expressões exatas do diagnóstico e retorna top 8 por consulta com título, DOI, posição e score. É somente leitura e deve ser executado separadamente em TEST e PRIMARY.
- O harness não altera a RPC, não é usado pela aplicação e não adiciona funções Vercel. Ele torna a comparação reproduzível; ainda não calcula métricas de relevância porque os julgamentos precisam ser revisados independentemente.
- A CI do commit do harness está em andamento no momento do registro; validar o resultado antes de declarar o commit aprovado.


### Benchmark graduado da expansão lexical PT → EN (2026-12-06)

- Adicionado `scripts/knowledge-lexical-expansion-benchmark.sql` para calcular Precision@5, Recall@5, MRR e nDCG@5 com julgamentos por DOI e relevância graduada (3=direta, 2=parcial). O script é somente leitura e não altera a RPC de produção.
- Executado diretamente em TEST e PRIMARY. As quatro consultas produziram os mesmos resultados e métricas nos dois projetos:
  - Customer journey: P@5 0.40, R@5 1.00, MRR 1.00, nDCG@5 1.00 (2 julgamentos relevantes; ambos recuperados).
  - Customer measurement: P@5 0.20, R@5 1.00, MRR 1.00, nDCG@5 1.00 (1 julgamento relevante; recuperado).
  - Digital patient feedback: P@5 0.20, R@5 1.00, MRR 1.00, nDCG@5 1.00 (1 julgamento relevante explicitamente cadastrado; recuperado).
  - Patient quality: P@5 0.20, R@5 0.3333, MRR 0.20, nDCG@5 0.2097 (apenas 1 dos 3 julgamentos relevantes recuperado no top 5).
- **Limitação metodológica:** os julgamentos são incompletos e provisórios. Em particular, os resultados não julgados são tratados como irrelevantes pelo cálculo, o que pode inflar métricas (notadamente nDCG de digital feedback). Não interpretar estes números como qualidade geral ou critério de release; revisar os top resultados e adicionar julgamentos explícitos para falsos positivos antes de uma comparação definitiva.
- Resultado qualitativo: a expansão conceitual recupera documentos pertinentes em três dos quatro temas, mas qualidade hospitalar tem baixa precisão e deixa dois julgamentos relevantes fora do top 5. Não ativar fallback genérico nem promover expansão para produção.
- Commit do harness: `562ef6b`; correção da fórmula de IDCG: `9df21b7`. CI do commit de correção #2041 estava pendente no momento da atualização.
- Próxima ação: revisão humana de todos os candidatos top 8 por consulta, com rótulos explícitos relevantes/parciais/irrelevantes; depois ampliar as consultas PT/EN e automatizar a comparação baseline vs expansão.


### Revisão de julgamentos do top 8 e correção de métricas (2026-12-06)

- A inspeção dos candidatos top 8 por tema revelou que o benchmark inicial subestimava cobertura de julgamento: resultados sem rótulo estavam sendo implicitamente tratados como irrelevantes. O SQL foi corrigido para preservar `NULL` nos itens não julgados, expor `judged_at_5`, `unjudged_at_5` e `judgment_coverage_at_5`, e reportar Precision@5 como limite inferior.
- Os candidatos recuperados receberam rótulos preliminares por DOI/título (3=direto, 2=parcial, 1=fraco, 0=explicitamente irrelevante). A revisão é temática baseada nos títulos, não validação integral dos abstracts; deve continuar marcada como provisória.
- Após ampliar os julgamentos, o benchmark foi executado novamente em TEST e PRIMARY. As duas bases retornaram resultados idênticos:
  - Customer journey: 2/2 julgados, ambos relevantes; Precision@5 inferior 0.40, Recall@5 1.00, MRR 1.00, nDCG@5 1.00.
  - Customer measurement: 1/1 julgado, relevante; Precision@5 inferior 0.20, Recall@5 1.00, MRR 1.00, nDCG@5 1.00.
  - Digital patient feedback: 3/3 julgados, 2 relevantes e 1 irrelevante; Precision@5 inferior 0.40, Recall@5 1.00, MRR 1.00, nDCG@5 1.00.
  - Patient quality: 5/5 julgados no top 5, todos relevantes; Precision@5 inferior 1.00, Recall@5 0.625 (5 dos 8 julgamentos relevantes recuperados), MRR 1.00, nDCG@5 0.6438.
- A aparente melhora em patient quality resulta da revisão dos rótulos dos candidatos concretos: o artigo sobre fisioterapia em centro NHS recebeu relevância fraca (1), enquanto estudos sobre liderança, transição hospital-casa e experiência do paciente receberam relevância parcial (2). Isso não equivale a um julgamento clínico/editorial profundo. O nDCG menor indica que a ordenação graduada ainda pode melhorar.
- O valor alto de nDCG nos demais temas deve ser lido junto com cobertura e tamanho pequeno do conjunto; não é evidência de generalização. A avaliação ainda contém apenas quatro consultas de expansão lexical e julgamentos preliminares. Não ativar expansão em produção.
- Correção implementada em `scripts/knowledge-lexical-expansion-benchmark.sql`; commit `32121b0` corrige o tratamento de itens não julgados e `0b919f2` amplia os julgamentos.
- CI do commit `0b919f2` (#2044) estava em andamento durante esta atualização. O commit anterior do harness (#2042) também não tinha conclusão final no momento da verificação.
- Próxima etapa: aumentar o conjunto para pelo menos 20 consultas PT/EN, incluindo domínios fora de saúde e customer journey, e criar comparação offline baseline estrito vs expansão lexical com julgamentos explícitos. Manter produção inalterada até cobertura e precisão serem adequadas.


### Diversidade temática e diagnóstico de cobertura (2026-12-06)

- Verificada a composição real em TEST e PRIMARY: 56 documentos ativos, com paridade por provedor e idioma:
  - Europe PMC: 30 documentos em inglês; 16 com abstract e chunks.
  - Crossref: 14 documentos em inglês; nenhum abstract/chunk.
  - OpenAlex: 12 documentos em inglês; nenhum abstract/chunk.
- A concentração de resultados hospitalares decorre principalmente da composição atual do corpus: Europe PMC representa 53,6% dos documentos e contém o único conteúdo chunked em volume relevante. Não é evidência de que a busca esteja configurada exclusivamente para medicina.
- Criado diagnóstico exploratório de 20 consultas distribuídas entre customer experience, finanças/fintech, tecnologia/IA, serviços/design, digital, produto, creator economy, workplace, commerce e saúde.
- Diagnóstico de cobertura (mesmos resultados em TEST e PRIMARY):
  - Customer experience geral: 26 documentos, essencialmente metadados/títulos, sem chunks.
  - Fintech, IA aplicada à experiência, jornada, medição, lealdade, serviço/design e online: resultados pontuais, em geral 1–2 documentos por consulta, sem chunks não médicos.
  - Saúde: patient-quality e patient-survey recuperam 10 e 8 documentos; há 8 e 5 documentos com chunks, respectivamente.
  - Creator economy, employee experience, e-commerce, product feedback e UX geral: zero resultados no corpus atual.
  - Customer-support retornou um estudo de experiência em laboratório hospitalar: falso positivo para atendimento genérico, evidenciando que coocorrência lexical não equivale a relevância.
- Criado `scripts/knowledge-domain-coverage-diagnostic.sql`, somente leitura, com contagem de documentos/chunks, top 3 e lacunas por domínio. Não atribui relevância automaticamente nem altera produção.
- O benchmark futuro separará (a) qualidade de recuperação onde há candidatos e julgamentos legítimos, (b) lacunas de cobertura sem corpus e (c) falsos positivos explicitamente rotulados. Não inventar julgamentos para temas sem documentos.
- Orientação multilíngue: corpus atual 100% marcado como inglês. Isso não impede a arquitetura de suportar novos idiomas, mas a qualidade por idioma depende de fontes e avaliação específicas. Preservar texto original, detectar idioma, manter lógica independente de locale e avaliar separadamente cada idioma; evitar PT→EN hardcoded como arquitetura definitiva.
- CI #2046 do commit `3633dba` ainda estava em execução no momento deste registro.
- Nenhuma alteração de schema, RPC, busca de produção ou ingestão; nenhuma nova Vercel Function.
- Próxima ação: curadoria estratificada de julgamentos por domínio, controles negativos e plano separado para ampliar corpus não médico, validando licença, qualidade e utilidade para insights antes de adicionar provedores.


### Fila de julgamentos estratificados (2026-12-06)

- Criado `scripts/knowledge-domain-judgment-queue.sql` para preparar uma fila de revisão humana de até cinco candidatos por consulta, com título, DOI, provedor, idioma, disponibilidade de abstract, trecho do abstract e score lexical.
- A fila foi executada em TEST e PRIMARY; resultados foram equivalentes. Ela inclui candidatos somente onde existem correspondências e linhas explícitas `coverage_gap_no_match` para consultas sem documentos. Nenhuma nota de relevância é gerada automaticamente.
- A fila cobre 20 consultas/10 domínios. 14 consultas têm candidatos e 6 têm lacuna completa no corpus. Em várias consultas não médicas, candidatos são metadados sem abstract; esses itens não podem receber julgamento forte sem evidência adicional.
- O resultado de customer-support é um candidato hospitalar sobre flebotomia; deve ser avaliado como potencial irrelevante para atendimento genérico, não promovido por correspondência lexical.
- O material atual não permite julgamento humano confiável em todos os 20 temas. A fila marca candidatos como `needs_human_judgment` e mantém gaps separados. Atribuir labels sem abstracts ou documentação suficiente fabricaria ground truth.
- CI #2048 do commit `bab7515` estava queued durante esta atualização.
- Próxima ação: obter abstracts legítimos para metadados candidatos (sem contornar licenças), curar candidatos relevantes e negativos por domínio, e só então calcular métricas graduadas por domínio/idioma. Para temas sem corpus, registrar cobertura insuficiente, não score zero do algoritmo.


### Validação de cobertura e fila estratificada (2026-12-06, atualização)

- CI #2049 (run 47668531139), no commit `0c62efd`, foi concluído com sucesso: os 21 passos passaram, incluindo build, testes de API/RLS, benchmark TEST, benchmark PRIMARY e verificação de paridade.
- Reexecutados os diagnósticos `knowledge-domain-coverage-diagnostic.sql` e `knowledge-domain-judgment-queue.sql` diretamente em TEST (`gzxvyfhaxeyurdkqdvwm`) e PRIMARY (`tawvmtfqvcniaoqovpzq`). Ambos são somente leitura.
- Cobertura: 20 consultas em cada banco, com os mesmos resultados funcionais e top 3. As cinco lacunas completas atuais são commerce/e-commerce, creator economy, product feedback, UX geral e employee experience. O diagnóstico anterior registrava seis; esta execução atualizada confirma cinco.
- Fila: 35 linhas por banco, compostas por 30 candidatos para julgamento e cinco linhas de lacuna. Os 30 candidatos cobrem 15 consultas; somente 7 têm abstract disponível e 23 são apenas metadados. Não atribuir julgamentos fortes aos itens metadata-only.
- Uma diferença de candidato foi observada na quinta posição de `cx-general`: pontuação empatada e título genérico “Customer Experience”, mas DOI/capítulo diferentes entre TEST e PRIMARY. Ambos são metadata-only e a diferença não altera o comportamento de busca de produção; é uma variação de desempate da fila diagnóstica, não um bloqueio de paridade funcional.
- Nenhum dado, schema, RPC, busca de produção, ingestão ou função Vercel foi alterado. Nenhum novo provedor foi integrado.

### Recursos globais para orientação e avaliação de IA (pesquisa, não integrados)

- **Wikidata** — candidato a grafo de conhecimento transversal para entidades, conceitos e relações multilíngues; conteúdo CC0. Usar preferencialmente consultas delimitadas ou dumps locais conforme volume, evitando depender de consultas amplas e frágeis ao endpoint público. https://www.wikidata.org/wiki/Wikidata:Data_access/en
- **World Bank Indicators API** e **UNdata API** — estatísticas estruturadas para contexto econômico, social e demográfico por país/período; não substituem estudos qualitativos nem evidência direta de feedback. Verificar termos de uso e metadados de cada conjunto. https://datahelpdesk.worldbank.org/knowledgebase/articles/889392 ; https://data.un.org/Host.aspx?Content=API
- **Hugging Face Datasets** — catálogo de conjuntos para treinamento e avaliação; cada dataset deve ser avaliado individualmente por licença, origem, idioma, representatividade, dados pessoais e adequação à tarefa. Dataset cards documentam contexto, vieses e licença. https://huggingface.co/docs/hub/en/datasets-overview ; https://huggingface.co/docs/hub/main/datasets-cards
- **MTEB/MMTEB** — referência para avaliar embeddings em tarefas de classificação, clustering, recuperação e similaridade em múltiplos idiomas; inclui cobertura de mais de 250 idiomas e benchmarks específicos para português. É uma referência de avaliação, não um armazém de conhecimento para responder a usuários. https://docs.mteb.org/overview/available_benchmarks/
- **NIST AI RMF e Generative AI Profile** — documentos de orientação para governança, riscos, confiabilidade e uso responsável de IA. Servem como referência para políticas e controles internos, não como dados de domínio para responder sobre clientes. https://www.nist.gov/itl/ai-risk-management-framework
- **HELM (Stanford CRFM)** — framework/leaderboards de avaliação ampla de modelos, com métricas além de acurácia; entrou em maintenance mode em 1º de junho de 2026, portanto não deve ser assumido como plataforma ativa de evolução contínua. https://crfm.stanford.edu/helm/
- **Decisão arquitetural:** separar (1) RAG/conhecimento consultável, (2) instruções e taxonomias próprias, (3) datasets de treinamento e (4) benchmarks de avaliação. Não misturar automaticamente datasets de treinamento com o corpus de evidências do Warehouse. Preferir RAG e avaliação específica da ClarithmIA antes de fine-tuning; treinamento do zero não é necessário nesta fase.
- **Próximo passo de validação:** priorizar recuperação legal de abstracts para candidatos existentes e desenhar uma avaliação com controles positivos/negativos nos domínios sem cobertura. Não adicionar as fontes acima sem avaliar valor incremental, licença, custo operacional e a pergunta de legitimidade/valor da fonte.


## Arquitetura híbrida de inteligência da ClarithmIA (VISÃO FUTURA — ADIADA, 2026-12-06)

### Objetivo e princípio

Separar conhecimento sobre **como interpretar feedbacks** de conhecimento sobre **o mundo e os assuntos mencionados nos feedbacks**. O primeiro especializa a análise; o segundo fornece contexto factual. Não misturar os dois corpora nem tratar volume de documentos como sinônimo de qualidade.

### O que manter

1. **Knowledge Warehouse atual** como núcleo de conhecimento geral baseado em evidências. Manter OpenAlex, Crossref e Europe PMC, suas regras de licença, snapshots e deduplicação. Preservar a ingestão metadata-only quando não houver direito de armazenar abstracts/texto. A cobertura atual é insuficiente e desequilibrada, mas isso não justifica descartar o trabalho existente.
2. **Pipeline de ingestão e recuperação atual** como base técnica, mantendo os diagnósticos de cobertura, fila de julgamento e benchmark. Evoluir por etapas, sem reescrever o mecanismo antes de demonstrar necessidade.
3. **Avaliação offline e paridade TEST/PRIMARY** como gates para qualquer mudança que afete recuperação ou qualidade. Separar cobertura do corpus, qualidade de retrieval, qualidade de interpretação e qualidade dos Insights.
4. **Texto original e idioma de origem** como dados primários. Não impor inglês ou português como idioma canônico; medir qualidade por idioma.

### O que adicionar

#### A. Feedback Intelligence Warehouse (novo domínio especializado)

Corpus independente, orientado a tarefas reais de feedback, com material legalmente reutilizável sobre:
- sentimento, emoção, intenção, aspecto/atributo e tópico;
- reclamações, elogios, solicitações, sugestões e motivos de contato;
- satisfação, esforço, lealdade, confiança, churn e experiência;
- avaliações/reviews, pesquisas, NPS/CSAT/CES e escalas;
- moderação, spam, abuso, sarcasmo, ambiguidade e detecção de feedback não acionável;
- sumarização, agrupamento temático, priorização, causa-raiz e geração de Insights com evidências.

Priorizar datasets públicos com licença compatível com uso comercial e documentação de proveniência, idioma, população, anotação e limitações. Exemplos de famílias a avaliar (não integradas nem aprovadas): datasets acadêmicos de sentiment/aspect-based sentiment, intenção de atendimento, classificação de solicitações, reviews e surveys. Não presumir que datasets encontrados em Kaggle, repositórios de terceiros ou páginas de modelos autorizem uso comercial, redistribuição ou treinamento.

#### B. General Knowledge Warehouse (evolução do armazém atual)

Manter o corpus científico atual e ampliar gradualmente para domínios globais: negócios, economia, tecnologia, educação, cultura, sociedade, meio ambiente, saúde, direito/regulação e setores de atividade. Avaliar fontes por valor incremental, diversidade geográfica/linguística, atualização, licença e disponibilidade de conteúdo legível. OpenAIRE, CORE, Zenodo, DOAJ e arXiv permanecem candidatos a avaliação, não integrações decididas. Wikidata pode fornecer entidades/relações; World Bank e UNdata, estatísticas contextuais. Não tratar estatísticas como evidência direta de satisfação individual.

#### C. Knowledge Framework (camada de conceitos)

Taxonomias e relações compartilhadas entre os dois armazéns: domínio, setor, produto/serviço, jornada, ator, necessidade, emoção, aspecto, causa, resultado e métrica. Usar identificadores estáveis, sinônimos e rótulos multilíngues. Wikidata pode auxiliar no alinhamento de entidades; taxonomias próprias da ClarithmIA devem representar conceitos específicos do produto e feedback. Guardar proveniência e versão das definições.

#### D. AI Guidance & Training (camada de orientação)

Separar quatro artefatos:
- instruções de sistema e políticas de análise;
- exemplos curados de entrada → interpretação → justificativa → Insight;
- datasets de treinamento/ajuste, isolados dos documentos consultáveis;
- templates e regras de saída para cada tipo de análise.

Começar com prompting estruturado, few-shot e RAG. Fine-tuning só quando houver conjunto curado, direitos de uso, volume suficiente, teste comparativo e ganho comprovado. Não treinar automaticamente o modelo a partir de todo feedback recebido: dados de clientes são privados, enviesados e potencialmente sensíveis; exigir consentimento/base legal, isolamento por tenant, minimização e controles de retenção.

#### E. AI Evaluation (camada automatizada)

Executar avaliações offline e regressivas por tarefa, domínio e idioma. Cobrir precisão/recall/F1 quando houver labels, concordância com avaliadores, calibração, groundedness/citações, consistência, robustez a sarcasmo/ambiguidade, falsos positivos, vieses e qualidade de agrupamentos/Insights. Manter conjuntos positivos, negativos e casos difíceis; registrar versão do dataset, prompt, modelo e métricas. Automação pode executar testes e detectar regressões, mas não deve fabricar rótulos de verdade: novos julgamentos precisam de evidência e curadoria humana ou de protocolo validado.

### Organização lógica dos dados

- `feedback_knowledge`: datasets e documentos específicos de feedback, com licença, fonte, idioma, tarefa e esquema de anotação.
- `general_knowledge`: documentos e estatísticas gerais, com licença, provedor, domínio, país/região, idioma e data de validade.
- `knowledge_concepts`: conceitos, taxonomias, sinônimos, relações e versões.
- `ai_guidance`: instruções, exemplos aprovados, políticas e templates versionados.
- `ai_evaluation`: casos de teste, labels, controles negativos, métricas, execuções e regressões.

Esses nomes são domínios lógicos propostos, não exigência de criar cinco schemas/tabelas Supabase agora. A implementação física deve reutilizar estruturas existentes quando possível e só criar novas tabelas após desenho de dados, RLS, isolamento multi-tenant, custo e impacto nas 12 serverless functions.

### Fluxo de inteligência

1. Receber feedback e preservar conteúdo original, origem, tenant, consentimento/base legal e idioma.
2. Aplicar orientação específica de feedback para detectar intenção, sentimento, aspectos, tópicos e qualidade da evidência.
3. Recuperar conceitos do Knowledge Framework e, quando necessário, evidências do General Knowledge Warehouse.
4. Gerar Insight distinguindo observação do feedback, interpretação e contexto externo; citar evidências e explicitar incerteza.
5. Avaliar automaticamente a saída e registrar métricas sem reutilizar dados privados de clientes para treinamento não autorizado.
6. Incorporar exemplos ao conjunto curado apenas após revisão, anonimização quando aplicável e autorização adequada.

### Ordem recomendada de implementação

1. Finalizar a qualidade e cobertura do Warehouse atual, sem ativar expansão lexical experimental.
2. Desenhar o esquema lógico comum de proveniência, licença, idioma, domínio e versionamento.
3. Fazer inventário de datasets específicos de feedback e avaliar licença comercial, representatividade, idiomas, qualidade dos rótulos e utilidade para os Insights.
4. Criar primeiro um benchmark especializado de feedback (tarefas, casos positivos/negativos e métricas), antes de ingerir grandes volumes.
5. Implementar o Feedback Intelligence Warehouse como domínio separado e pequeno piloto, mantendo o General Knowledge Warehouse independente.
6. Criar o Knowledge Framework e conectá-lo aos dois domínios.
7. Construir AI Guidance & Training e AI Evaluation integrados ao AI Studio.
8. Expandir idiomas e domínios com métricas de cobertura e qualidade separadas.

### Critérios obrigatórios para qualquer nova fonte

- A fonte oferece conteúdo legítimo e suficiente para melhorar a interpretação de feedback ou o contexto dos Insights?
- A licença permite o uso pretendido em SaaS comercial, armazenamento, embeddings, treinamento e eventual redistribuição?
- Há diversidade real de setores, países e idiomas, ou apenas volume?
- Existe documentação de origem, método de coleta, anotação, vieses e atualização?
- O valor incremental justifica manutenção, ingestão, deduplicação e custo operacional?

**Limites e decisão atual:** a arquitetura é uma proposta de organização. Nenhuma nova fonte/dataset foi integrada, nenhum treinamento foi iniciado e nenhuma mudança de schema/RPC/produção foi autorizada por este registro. A meta é automatizar ingestão permitida, recuperação e avaliação; não automatizar decisões de licença, criação de ground truth ou treinamento indiscriminado com dados de usuários.


## Decisão de escopo: adiar a arquitetura híbrida ampliada (2026-12-06)

**Decisão do produto:** a arquitetura híbrida descrita acima fica registrada exclusivamente como visão futura. Não implementar agora. O usuário prioriza concluir o trabalho já planejado, evitar alongar o cronograma com novos armazéns e reduzir o custo de testes, validações e manutenção antes do lançamento.

### Escopo ativo até nova decisão

- Continuar somente com os armazéns e provedores já existentes: OpenAlex, Crossref e Europe PMC.
- Prosseguir com as fases anteriormente planejadas de qualidade do Warehouse e IA, incluindo correções e validações necessárias ao escopo atual.
- Manter os diagnósticos, benchmarks, critérios de licença, deduplicação e verificação funcional TEST/PRIMARY já estabelecidos.
- Não iniciar agora o Feedback Intelligence Warehouse, novos datasets de treinamento, Knowledge Framework independente, novo sistema de AI Guidance & Training ou expansão para fontes globais adicionais.
- Não adicionar novas fontes como Wikidata, World Bank, UNdata, OpenAIRE, CORE, Zenodo, DOAJ ou arXiv nesta fase.
- Não iniciar fine-tuning nem treinamento de modelo próprio como parte desta etapa.

### Quando revisitar

Reavaliar a arquitetura híbrida perto da preparação para o lançamento global, quando o escopo principal estiver concluído e houver tempo para avaliar incrementalmente o benefício, licenças, custo, cobertura por idioma e esforço de validação. A implementação futura deve ser seletiva: adicionar apenas componentes que demonstrem ganho claro, sem obrigação de construir todas as camadas propostas.

### Regra de execução

Até que o usuário autorize explicitamente a retomada dessa visão futura, o roadmap ativo permanece o plano anterior de conclusão do Warehouse e da IA com os recursos já existentes. Esta anotação não altera schema, ingestão, RPC, busca, dados, integrações, treinamento, deploy ou funções Vercel.


## Triagem preliminar assistida por IA (2026-12-06)

- Com autorização explícita do usuário, foi realizada triagem assistida por IA de sete candidatos com abstracts disponíveis, usando notas contextuais 0–3 e justificativa por consulta.
- Resultado: seis candidatos receberam nota preliminar 3 para consultas específicas de experiência/comunicação/qualidade/pesquisa de pacientes; um estudo de flebotomia recebeu nota 1 para customer support genérico por ser adjacente e restrito a serviço laboratorial hospitalar. O estudo pode continuar útil em consultas de experiência em saúde.
- Os rótulos são provisórios, assistidos por IA e baseados nos abstracts; não são ground truth humano, não devem ser extrapolados para outros domínios e não foram gravados no banco.
- Candidatos sem abstract permanecem sem nota. Não calcular métricas globais a partir desta amostra concentrada em saúde.
- Detalhes, DOI e justificativas: [docs/KNOWLEDGE_WAREHOUSE_AI_TRIAGE_2026-12-06.md](KNOWLEDGE_WAREHOUSE_AI_TRIAGE_2026-12-06.md).
- TEST e PRIMARY foram comparados: 16 abstracts/16 DOIs distintos em cada banco, com fingerprint DOI+abstract idêntico. A fila de julgamentos permaneceu funcionalmente equivalente.
- Nenhuma alteração de dados, schema, RPC, ingestão, busca, função Vercel ou provedor foi feita.
- Próximo passo: controles positivos/negativos não médicos com evidência já disponível, mantendo cobertura insuficiente separada de relevância e qualidade de ordenação.


### Controles diagnósticos não médicos (2026-12-06)

- Criado `scripts/knowledge-domain-control-benchmark.sql`, somente leitura, com consultas de CX geral, jornada, medição, suporte e product feedback; julgamentos por DOI, resultados não julgados em separado e controles negativos explícitos. Não altera a RPC nem a busca de produção.
- Executado em TEST e PRIMARY. Os cinco resultados foram funcionalmente idênticos.
- CX geral: 5 resultados; 3 positivos conhecidos nas posições 1–3 e 2 metadata-only sem julgamento nas posições 4–5. A amostra não autoriza afirmar precisão completa; os positivos são julgamentos provisórios de título.
- Jornada do cliente: 2 resultados; ambos alinhados (um direto e um parcial), mas ambos metadata-only.
- Medição de CX: 1 resultado diretamente alinhado, metadata-only.
- Suporte genérico: 1 resultado, estudo hospitalar de flebotomia com NPS/CES e entrevistas; classificado como adjacente/fraco (nota 1), não como prova direta de suporte empresarial.
- Product feedback: zero resultados. É lacuna de cobertura, não falha de ranking.
- Os controles negativos explícitos foram definidos para os casos hospitalares em consultas genéricas de CX e para o modelo de service design em suporte-feedback, mas nenhum deles apareceu no top 5 dessas consultas. Portanto, **a taxa de falsos positivos não pode ser estimada nesta amostra**; ainda falta um hard negative não médico efetivamente recuperado e julgado.
- Limitação destacável: os positivos não médicos disponíveis no corpus são majoritariamente metadata-only, sem abstracts/chunks. Os resultados atuais testam correspondência bibliográfica e ranking lexical, não fundamentação semântica em texto integral.
- Nenhum dado/schema/RPC/ingestão/produção foi alterado; nenhuma nova fonte foi adicionada.
- Próxima etapa: validar comportamento da camada de IA ao consumir evidências escassas, sem inventar contexto, com citação/abstenção e incerteza explícita; manter expansão do corpus fora do escopo até nova autorização.


## Knowledge Framework Lite — implementação inicial (2026-12-06)

**Escopo autorizado e implementado:** taxonomia estática consultiva de seis domínios, vocabulário PT/EN, conceitos de feedback/atores/métricas, cautelas de contexto e orientação compacta para a camada de IA.

- Implementação: `server/lib/knowledge-framework.ts`, versão `1.0.0`.
- Domínios: Customer Experience; Product and UX; Creators and Communities; Employee Experience; Commerce and Services; Health and Patients.
- Conceitos com distinções explícitas: feedback; customer; employee; patient; audience; NPS; CSAT; CES; engagement.
- A função `classifyKnowledgeDomains` produz correspondências diagnósticas por termos, permite múltiplos domínios e devolve lista vazia para texto desconhecido. Lista vazia significa **não classificado/sem sinal lexical**, não irrelevante.
- A orientação `KNOWLEDGE_FRAMEWORK_AI_GUIDANCE` foi conectada ao prompt da IA junto das instruções existentes de evidência externa. Reforça que a taxonomia é auxiliar, não prova; metadados não equivalem a leitura de abstract/full text; ausência de correspondência não é irrelevância; estudos de saúde não devem ser generalizados para suporte empresarial.
- Métricas NPS, CSAT e CES têm definições e limites distintos. “Engagement/engajamento”, “support/suporte” e “service/serviço” exigem contexto para evitar confusão entre audiência, equipe interna, clientes e pacientes.
- Testes dedicados: `tests/api/knowledge-framework.test.ts`.
- Nenhum ranking, query/RPC, ingestão, provedor, schema, dado Supabase, migration, embedding, treinamento ou fine-tuning foi alterado. Não foram adicionadas funções Vercel.
- **Limitação destacável:** a classificação atual é lexical e consultiva; não é classificador semântico nem traduz consultas. Não resolve lacunas de cobertura documental, não cria evidência e não deve filtrar resultados de produção. Expansão lexical PT→EN permanece desativada.
- Próxima etapa: executar testes focados e validação CI; depois avaliar casos reais de ambiguidade e cobertura antes de considerar qualquer influência sobre retrieval/ranking.

- Correção pós-CI: incluído o sinônimo inglês `customer satisfaction` no domínio de CX e alinhada a asserção de teste à redação real da cautela de CSAT; nova validação executada após essas correções.

- Refinamento após revisão funcional: `engagement/engajamento` agora é reconhecido nos domínios de Criadores e Comunidades e de Employee Experience, permitindo classificação sobreposta em vez de atribuição automática apenas à equipe interna; teste dedicado cobre a ambiguidade.

- Investigação da CI #2067: o novo teste de ambiguidade falhou porque o termo genérico `engagement/engajamento` estava cadastrado no domínio de Criadores, mas no domínio de colaboradores constava apenas `employee engagement`. Corrigido adicionando o termo genérico também a Employee Experience; a classificação agora pode retornar os dois domínios conforme a orientação contextual. A falha foi isolada a esse teste novo (272 passaram, 1 falhou e 3 foram ignorados); nenhuma falha funcional externa foi indicada por esse resultado.


## Licensed abstract excerpt retrieval (2026-12-06)

The ranked retrieval RPC now returns bibliographic metadata plus up to two short, query-matched excerpts per document only when the document reuse policy is `abstract_allowed`, its license is explicitly allowlisted (CC0/CC BY versions), and chunk provenance independently records the same license and reuse policy. Each excerpt carries its chunk index, language, license and content type. The RPC never returns `full_text`, remains `SECURITY INVOKER`, and retains service-role-only execution and explicit tenant scope filtering.

The application maps only allowlisted, provenance-matching excerpts into `knowledgeEvidence`. Metadata-only records carry no excerpt and an explicit note; the AI guidance distinguishes direct abstract excerpt evidence from bibliographic-only references and prohibits treating either as evidence of tenant feedback or claiming full-article reading. Chat remains best-effort if retrieval is unavailable.

Operational verification (2026-12-06): the same RPC definition is active in TEST and PRIMARY. Both returned the same CC BY Europe PMC hospital-support-services evidence with two query-matched excerpts (each no longer than 1,200 characters). Both databases contain 56 active documents and 35 chunks. The function is SECURITY INVOKER; execution is denied to anon and authenticated and granted only to service_role. The query keeps global/operational records and filters tenant records by the supplied organization ID. The application transports knowledgeEvidence into the workspace prompt context; its instructions distinguish licensed abstract excerpts from metadata-only references and prohibit using external literature as evidence of tenant feedback. Full-text article content is never returned. The active function definition hash is identical across TEST and PRIMARY (`ec89d3739415e594d7531de83f93c17f`). A negative-control query for `customer experience` returned ten OpenAlex/Crossref metadata-only records, each with `excerpt_count = 0`, in both databases; the corpus currently contains 36 metadata-only and 20 abstract-eligible documents. The two databases also returned matching excerpt counts for the licensed hospital-support-services query.


## Bilingual retrieval bridge (2026-12-06)

The English-heavy corpus does not dictate the language of the assistant's answer: provider system instructions explicitly require responding in the user's language. The actual limitation was retrieval recall: PostgreSQL full-text search with the simple configuration does not translate Portuguese concepts into English, so Portuguese-only queries could miss relevant English records.

A lightweight deterministic PT→EN query bridge now adds bounded domain alternatives (customer experience/journey/satisfaction, patient experience/feedback/service quality, product feedback, employee experience, creator/audience/community feedback). It expands only the search query; it does not translate user messages, alter output language, add a provider, or change stored data. English queries remain unchanged. This is an initial domain vocabulary, not full multilingual semantic search; Spanish and other languages remain future coverage work.

The AI system prompt already instructs both Groq and Gemini to respond in the user's language. Workspace facts remain grounded in workspace evidence; external literature remains separate methodological context. The existing Portuguese benchmark cases exercise the query bridge.


### Bilingual query diagnostic (2026-12-06)

Read-only SQL probes against TEST and PRIMARY used the same Portuguese-intent queries with the exact PT→EN alternatives produced by the application helper. Both databases returned identical ordered results:
- Customer experience / satisfaction: eight English CX records, including customer journey and service-design literature.
- Patient feedback / digital platforms: eight healthcare records, including digital patient feedback and patient-experience literature.
- Customer journey / digital experience: matching customer-journey and online-CX records.

These probes demonstrate improved cross-language retrieval recall for the sampled concepts, not full multilingual quality. Some results remain metadata-only, and the patient query includes adjacent healthcare literature; relevance thresholds and broader language/domain evaluation remain future quality work. The code-level tests were added but could not be executed in the current environment.


## Consumo pelo Chat IA e geração de materiais (2026-12-08)

O fluxo de recuperação é executado pelo backend em cada solicitação de chat, com filtro pelo ID da organização ativa. O resultado não é uma base de conhecimento enviada para treinamento do Groq: é contexto recuperado do Supabase e injetado na solicitação do modelo a cada interação. O Chat IA usa Groq como provedor de geração para dados reais, conforme as regras de ZDR já configuradas.

A geração de artefatos passou a incluir explicitamente esse mesmo contexto do Armazém de Conhecimento. Regras de uso:
- Trechos de abstract só são enviados como evidência textual quando o registro e o trecho passam pela allowlist de licença e política de reutilização.
- Referências `metadata_only` podem ser citadas como referências bibliográficas, mas não sustentam afirmações sobre resultados do estudo.
- Evidência externa deve ficar separada de feedbacks do workspace; nunca deve ser descrita como opinião de clientes, criadores ou membros.
- O Armazém é best-effort: indisponibilidade ou ausência de resultados não bloqueia o Chat IA nem autoriza alegar que pesquisa foi realizada.
- A recuperação atual continua baseada em PostgreSQL full-text search, não embeddings semânticos.
