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
Migration: `20261204150000_knowledge_warehouse_foundation.sql`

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
The first implementation uses PostgreSQL full-text search (GIN + `tsvector`). The `vector` extension is available in both Supabase projects but intentionally not enabled yet. Select embedding model and vector dimension only after a Portuguese/English relevance benchmark. This avoids a premature schema lock-in and avoids paid inference dependencies.

## Operations
- Ingestion runs separately from chat requests.
- Incremental sync uses source cursors, ETag/Last-Modified where available, content hashes, bounded batches, backoff and 429 handling.
- Never store API secrets in source config or documents.
- Failed ingestion must not interrupt chat.
- No additional Vercel Serverless Function is introduced by this foundation.
- Apply the same schema migration to test and primary projects; migration-history timestamp differences are not normalized.

## Follow-up implementation
1. Benchmark open multilingual embedding models in PT/EN.
2. Implement ingestion workers for OpenAlex and Crossref with free public API limits, backoff and cache.
3. Add hybrid semantic + lexical retrieval only after benchmark.
4. Connect retrieval to chat as an independent evidence provider; do not modify the Groq integration in this workstream.
5. Add official integration documentation sources after inventorying the integrations actually enabled.
6. Add ingestion health monitoring and freshness checks.


## Initial catalog seed (2026-12-04)
The source registry is populated in both Supabase projects with OpenAlex and Crossref as global metadata-only sources. Two verified bibliographic records were seeded in both projects:
- OpenAlex W2601230726 — *Customer experience – a review and research agenda* (Jain, Aagja, Bagdare; DOI 10.1108/jstp-03-2015-0064; 2017-05-08). Closed access; metadata only.
- Crossref DOI 10.1111/ijcs.12966 — *Exploring online customer experience: A systematic literature review and research agenda* (Kacprzak & Hensel; 2023-06-26). Publisher presents a full-access page, but no reusable license was verified; metadata only.

This is a curated initial seed, not yet an automated recurring harvester. Each provider has an ingestion-run record. No abstracts, full text or chunks were stored because reuse permission has not been confirmed. The first automated ingestion worker and scheduled refresh remain follow-up work.

## Embedding candidate (not yet approved)
Candidate for PT/EN evaluation: `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (Apache-2.0, 50 languages, 384-dimensional vectors). It remains a benchmark candidate, not a production decision. The Hugging Face hosted inference service is not a required dependency; local/self-hosted inference is preferred where feasible.
