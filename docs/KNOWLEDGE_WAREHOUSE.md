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

**Current corpus limitation:** the bootstrap catalog contains only two active metadata records per database (OpenAlex and Crossref). There are currently zero chunks, zero embeddings and no scheduled ingestion job. Full-text retrieval is operational over metadata, but it is not yet a broad scientific knowledge corpus and does not provide semantic retrieval.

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
- The metadata full-text migration was applied successfully to test project `gzxvyfhaxeyurdkqdvwm` and primary project `tawvmtfqvcniaoqovpzq`.
- Verification confirmed the generated search column, GIN index and RPC exist in both databases; a live RPC query for “customer satisfaction” returned the same OpenAlex bibliographic title in both.
- The server retrieval client now calls the ranked RPC and passes the tenant organization ID. A regression test covers RPC use, scope conditions and service-role-only grants.
- The commit that introduced the RPC and retrieval client: `77fa6ed` and `0ecd355`; test coverage: `9d17bd0`. CI is running for the latest test commit at the time of this note.
- No vector extension, embeddings, chunks, or scheduled refresh have been enabled. No Groq routing/provider code was modified in this workstream.

## Follow-up implementation
1. Make CI pass for the full knowledge RPC/retrieval regression tests and verify the Preview HTTP suite after latest changes.
2. Implement chunk generation only for sources/content whose license explicitly permits it; do not turn bibliographic metadata into invented excerpts.
3. Benchmark open multilingual embedding models in PT/EN before enabling vector support.
4. Implement a bounded ingestion scheduler for OpenAlex and Crossref with free public API limits, backoff and cache.
5. Add hybrid semantic + lexical retrieval only after benchmark and vector support validation in both projects.
6. Connect official integration documentation sources after inventorying the integrations actually enabled.
7. Add ingestion health monitoring and freshness checks.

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


## Incremental scheduling update (2026-12-04)

The collector now reads `next_check_at` and skips each active provider whose scheduled check is still in the future. Sources with a null schedule remain immediately eligible; overdue sources proceed through the existing metadata-only ingestion path. The response distinguishes `not_due`, `not_configured`, and deadline-deferred providers, and increments the skipped count for not-yet-due sources.

**Automation status:** this is due-time enforcement, not an active scheduler. No recurring job is enabled yet. A scheduler must call the existing authenticated `/api/knowledge/ingest` endpoint and target the test and primary Supabase environments independently; do not assume one Vercel deployment writes to both databases. Before enabling automation, confirm the separate deployment URLs, internal-auth secrets and preview protection requirements. This preserves the single centralized Vercel API function and avoids consuming another serverless function.

**Data quality note:** OpenAlex and Crossref currently contribute bibliographic metadata only. We still need abstracts/full-text rights review and chunk ingestion before describing the warehouse as a substantive evidence corpus. The integration acceptance question remains: “Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”
