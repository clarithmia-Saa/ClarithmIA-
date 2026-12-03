# AI Engine — Shared Rate-Limit and Concurrency Plan

Status: planned; not implemented.
Target branch: test/vercel-multitenant.
Scope: existing api/index.ts dispatcher and server/lib/ai-engine.ts; do not add a Vercel function.

## Finding

The current engine applies a per-request timeout with AbortController and correctly refuses to route real workspace data to Gemini when Groq returns HTTP 429. However, there is no shared admission control before provider calls. A process-local counter would not solve this on Vercel because independent serverless instances do not share memory.

Groq is metered, so unbounded parallel requests can also create avoidable rate-limit responses and unpredictable spend.

## Recommended implementation (free-tier-compatible)

Use the existing Supabase Postgres project as the shared coordination point. Implement a small lease-based semaphore with an atomic Postgres RPC, not a new serverless endpoint:

1. Create a private coordination table containing a lease ID, scope key, and expiry. Enable RLS and deny access to anon/authenticated roles; only the server service role may execute the RPC.
2. Add one SECURITY DEFINER RPC that atomically removes expired leases, checks global and per-organization concurrency ceilings, and inserts a lease only when both ceilings allow it. Fix search_path, validate inputs, and grant execute only to service_role.
3. Acquire the lease immediately before a Groq call and release it in finally. Use a conservative TTL longer than the provider timeout so crashed instances cannot hold capacity indefinitely.
4. If the shared limiter is unavailable, fail closed for AI provider calls with a retryable, explicit service-unavailable response; do not silently bypass the limiter. Do not block feedback ingestion/persistence.
5. On HTTP 429, honor a bounded Retry-After value in the response to the caller and optionally record a shared cooldown in a later phase. Do not automatically retry the same expensive request in a tight loop and do not fall back to Gemini for raw workspace data.
6. Return a clear retryable overload response when no lease is available. Add fair per-organization limits so one tenant cannot consume all provider capacity.

## Rollout sequence

- Implement schema/RPC migration on the TEST Supabase project only.
- Add unit tests for atomic admission decisions, expiry recovery, release idempotency, tenant isolation, limiter outage, and concurrent acquisition.
- Add integration tests using independent DB clients to prove the limit is shared across instances.
- Deploy Preview and run a small authenticated concurrency test with synthetic data only.
- Verify the single API entry point remains the only Vercel function (1/12), then synchronize the same schema/functionality to the principal project only under the established project approval process.
- Never run production load tests or send synthetic concurrency traffic to the real Groq key unless a dedicated low-cost test budget and explicit approval exist.

## Acceptance criteria

- Concurrent acquisitions across independent processes never exceed the configured global or tenant ceiling.
- Expired leases recover capacity after a simulated crashed invocation.
- A rejected acquisition makes zero calls to Groq.
- Limiter/database failure does not bypass admission control.
- Groq 429 is surfaced with a bounded retry hint; real workspace data is never sent to Gemini as fallback.
- Normal traffic, ingestion, persistence, and the existing 12-function ceiling remain unaffected.

## Current status

The existing implementation has per-request timeouts and safe provider routing, but no distributed concurrency/rate limiter. This document records the next implementation step; no schema, runtime behavior, environment variables, or production resources are changed by this plan.