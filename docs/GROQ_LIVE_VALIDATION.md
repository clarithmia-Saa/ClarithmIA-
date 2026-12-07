# Groq live validation — synthetic data only

## Purpose

This workflow validates real HTTP calls to Groq through the ClarithmIA AI engine without Vercel, Supabase credentials, workspace access, or customer feedback. It is manually triggered and uses four short synthetic scenarios.

## One-time GitHub setup

1. Open the repository Settings.
2. Go to Secrets and variables → Actions.
3. Select New repository secret.
4. Set the name to `GROQ_API_KEY`.
5. Paste the API key created in the Groq console as the value. Never commit the key or paste it into an issue/chat.
6. Save the secret.

Optional repository variable: `GROQ_MODEL` is not required. The workflow defaults to `openai/gpt-oss-120b`; the manual workflow input can override the model for a single run.

## Run it

1. Open the repository Actions tab.
2. Select **Groq live validation (synthetic data)**.
3. Select **Run workflow**, keep the branch as `main`, and optionally enter a model override.
4. Open the run and inspect all four scenario results.

The workflow is manual only. It does not run on pushes, deploy the app, access Supabase, or consume Vercel Functions.

## Scenarios

- Workspace evidence fidelity: one fictional feedback record in Portuguese; checks that the answer uses the supplied evidence and does not assert an unsupported technical cause.
- General knowledge: a question about understeer in virtual motorsport; checks that the Chat answers the actual subject rather than forcing feedback analytics.
- Missing workspace evidence: asks for top workspace problems with an empty synthetic context; checks that the model discloses the absence of evidence rather than inventing findings.
- Structured feedback analysis: sends one fictional Portuguese operational-outage record through `analyzeFeedbackWithAI`; checks neutral sentiment, evidence-grounded sentiment excerpts, critical urgency, and an explanation grounded in the team-wide impact/deadline.

Each conversational scenario requires a non-empty answer from Groq; the structured scenario checks normalized sentiment and urgency fields. Narrow empty-workspace/general scenarios use the engine's lower recent-sample response budget to reduce token pressure. A scenario retries only HTTP 429 rate-limit failures, at most twice after the first attempt, with a short delay derived from the provider's retry hint when available. Other errors and failed content assertions are not retried. Scenarios run sequentially. The test asserts the returned provider is Groq and checks basic content expectations. These are regression checks, not a complete human quality evaluation.

## Privacy and safety

- Only the hard-coded synthetic fixture is sent to Groq. Never add real feedback, real workspace identifiers, names, emails, URLs, tokens or production exports to this test.
- The test process temporarily sets the engine's real-data routing gates so it can exercise the same Groq provider path. In this isolated process the context is synthetic only; setting `AI_GROQ_ZDR_CONFIRMED` here is a test-only routing override and **does not mean Groq Zero Data Retention has been verified or approved for production**.
- The test disables the optional Supabase shared limiter and removes any Gemini key from the process environment. No Supabase credentials are required.
- The API key is provided only as a GitHub Actions secret and is not printed by the test.
- Each successful run makes four Groq requests; transient rate limiting can cause up to two additional attempts per scenario. It may incur provider usage charges or consume rate limits. Trigger manually and avoid repeated runs.

## Interpreting results

A green run confirms that the configured Groq key/model can serve the four synthetic requests through the current engine code. It does not certify ZDR, production privacy terms, real-workspace authorization, Supabase integration, Vercel deployment, all languages, or overall answer quality. A failed assertion may reflect model output variation; inspect the sanitized failure and adjust the test expectation only when the underlying behavior is genuinely acceptable.


## Rate-limit handling

The live test retries Groq HTTP 429 responses up to four attempts. It honors the
standard `Retry-After` response header when present; otherwise it parses the
provider's human-readable retry guidance in seconds (or milliseconds), adds a
small safety margin, and caps an individual wait at 30 seconds. The engine
preserves the parsed `retryAfterMs` as safe error metadata. No retry path logs
prompts, feedback fixtures, or API credentials.
