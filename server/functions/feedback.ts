import { requireSourcesAuth } from '../lib/auth.ts';
import { optionalEnv } from '../lib/env.ts';
import { AppError, badRequest } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { fetchJson } from '../lib/http-client.ts';
import { isPersistenceConfigured } from '../lib/sink.ts';

type FeedbackRow = {
  id: number; source: string; channel: string; external_id: string;
  author_name: string; author_handle: string | null; subject: string | null; text: string;
  url: string | null; metadata: Record<string, unknown> | null; created_at: string; received_at: string;
  sentiment_label: 'positive' | 'neutral' | 'negative' | 'mixed'; sentiment_score: number;
  category: string; topics: string[]; urgency_score: number;
  urgency_level: 'low' | 'medium' | 'high' | 'critical';
  urgency_reasons: string[]; confidence: number; summary: string;
  analysis_model: string; analysis_schema_version: string | null; analysis_details: Record<string, unknown> | null; reply_status: 'not_required' | 'not_eligible' | 'pending' | 'processing' | 'draft_available' | 'retryable_failed' | 'terminal_failed';
};

const PAGE_SIZE = 50;
const SELECT = [
  'id','source','channel','external_id','author_name','author_handle','subject','text','url','metadata',
  'created_at','received_at','sentiment_label','sentiment_score','category','topics',
  'urgency_score','urgency_level','urgency_reasons','confidence','summary',
  'analysis_model','analysis_schema_version','analysis_details','reply_status',
].join(',');

export default createHandler({
  name: 'feedback.list',
  methods: ['GET'],
  auth: 'none',
  cors: true,
  async handle({ req, url, log, deadlineAt }) {
    const identity = await requireSourcesAuth(req);
    const supabaseUrl = optionalEnv('SUPABASE_URL')?.replace(/\/+$/, '');
    const serviceKey = optionalEnv('SUPABASE_SERVICE_ROLE_KEY');
    if (!isPersistenceConfigured() || !supabaseUrl || !serviceKey) {
      throw new AppError(503, 'FEEDBACK_STORAGE_UNAVAILABLE', 'Feedback storage is not configured for this environment.', { retryable: true });
    }

    const rawLimit = Number(url.searchParams.get('limit') ?? PAGE_SIZE);
    const rawOffset = Number(url.searchParams.get('offset') ?? 0);
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > PAGE_SIZE ||
        !Number.isInteger(rawOffset) || rawOffset < 0 || rawOffset > 100000) {
      throw badRequest('INVALID_PAGINATION', 'Limit must be 1–50 and offset must be a non-negative integer.');
    }

    const query = new URLSearchParams({
      organization_id: 'eq.' + identity.orgId,
      select: SELECT,
      order: 'created_at.desc,id.desc',
      limit: String(rawLimit + 1),
      offset: String(rawOffset),
    });
    const search = url.searchParams.get('q')?.trim();
    if (search) {
      if (search.length > 120) throw badRequest('INVALID_SEARCH', 'Search query must be 120 characters or fewer.');
      // Strip PostgREST filter grammar and wildcard characters so user input is treated as literal text.
      const term = search.replace(/[\\,().:*%*_'"]/g, ' ').replace(/\s+/g, ' ').trim();
      if (term) {
        const pattern = '*'.concat(term, '*');
        query.set('or', '(text.ilike.' + pattern + ',author_name.ilike.' + pattern + ',author_handle.ilike.' + pattern + ',subject.ilike.' + pattern + ',source.ilike.' + pattern + ',channel.ilike.' + pattern + ',category.ilike.' + pattern + ',summary.ilike.' + pattern + ')');
      }
    }

    const source = url.searchParams.get('source')?.trim();
    if (source) {
      if (!/^[a-z0-9_-]{1,40}$/i.test(source)) throw badRequest('INVALID_SOURCE', 'The source parameter is invalid.');
      query.set('source', 'eq.' + source);
    }
    const sentiment = url.searchParams.get('sentiment');
    if (sentiment) {
      if (!['positive','neutral','negative','mixed'].includes(sentiment)) throw badRequest('INVALID_SENTIMENT', 'The sentiment parameter is invalid.');
      query.set('sentiment_label', 'eq.' + sentiment);
    }
    const urgency = url.searchParams.get('urgency');
    if (urgency) {
      if (!['low', 'medium', 'high'].includes(urgency)) throw badRequest('INVALID_URGENCY', 'The urgency parameter is invalid.');
      query.set('urgency_level', urgency === 'high' ? 'in.(high,critical)' : 'eq.' + urgency);
    }
    const category = url.searchParams.get('category')?.trim();
    if (category) {
      if (category.length > 80 || /[\\,().:*%*_'"]/g.test(category)) throw badRequest('INVALID_CATEGORY', 'The category parameter is invalid.');
      query.set('category', 'eq.' + category);
    }

    const intent = url.searchParams.get('intent');
    if (intent) {
      if (!['complaint', 'question', 'praise', 'feature_request', 'cancellation', 'other'].includes(intent)) throw badRequest('INVALID_INTENT', 'The intent parameter is invalid.');
      query.set('analysis_details->intent->>label', 'eq.' + intent);
    }

    const since = url.searchParams.get('since');
    if (since) {
      const timestamp = Date.parse(since);
      if (!Number.isFinite(timestamp)) throw badRequest('INVALID_DATE', 'The since parameter must be a valid ISO date.');
      // Inbox period is based on received_at, not the later analysis/creation timestamp.
      query.set('received_at', 'gte.' + new Date(timestamp).toISOString());
    }

    const action = url.searchParams.get('action');
    const status = url.searchParams.get('status');
    const team = url.searchParams.get('team');
    const supportedActions = ['ticket', 'reply_saved', 'resolved', 'escalated', 'assigned', 'roadmap'];
    if (action && !supportedActions.includes(action)) throw badRequest('INVALID_ACTION_FILTER', 'The action filter is invalid.');
    if (status && !['open', 'resolved'].includes(status)) throw badRequest('INVALID_STATUS_FILTER', 'The status filter is invalid.');
    if (team && !['product', 'engineering', 'support', 'design'].includes(team)) throw badRequest('INVALID_TEAM_FILTER', 'The team filter is invalid.');
    if (action || status || team) {
      const matching = { value: null as number[] | null };
      const intersect = (ids: number[]) => {
        const unique = [...new Set(ids.filter(Number.isSafeInteger))];
        matching.value = matching.value === null ? unique : matching.value.filter(id => unique.includes(id));
      };

      if (action) {
        if (action === 'reply_saved') {
          const replyUrl = supabaseUrl + '/rest/v1/inbox_replies?' + new URLSearchParams({
            organization_id: 'eq.' + identity.orgId, status: 'eq.draft', reply_type: 'eq.manual', select: 'feedback_id',
          }).toString();
          const replyResult = await fetchJson<Array<{ feedback_id: number }>>({
            upstream: 'Supabase', url: replyUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log,
          });
          intersect((replyResult.data ?? []).map(row => Number(row.feedback_id)));
        } else {
          const stateUrl = supabaseUrl + '/rest/v1/inbox_feedback_state?' + new URLSearchParams({
            organization_id: 'eq.' + identity.orgId,
            select: 'feedback_id,ticket_reference,assigned_team,assigned_user_id,is_escalated,is_roadmap,is_resolved',
          }).toString();
          const stateResult = await fetchJson<Array<{ feedback_id: number; ticket_reference: string | null; assigned_team: string | null; assigned_user_id: string | null; is_escalated: boolean; is_roadmap: boolean; is_resolved: boolean }>>({
            upstream: 'Supabase', url: stateUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log,
          });
          intersect((stateResult.data ?? []).filter(row =>
            action === 'ticket' ? Boolean(row.ticket_reference) :
            action === 'resolved' ? row.is_resolved === true :
            action === 'escalated' ? row.is_escalated === true :
            action === 'assigned' ? Boolean(row.assigned_team || row.assigned_user_id) :
            action === 'roadmap' ? row.is_roadmap === true : false
          ).map(row => Number(row.feedback_id)));
        }
      }

      if (status || team) {
        const ticketUrl = supabaseUrl + '/rest/v1/inbox_tickets?' + new URLSearchParams({
          organization_id: 'eq.' + identity.orgId,
          select: 'feedback_id,status,assigned_team',
        }).toString();
        const ticketResult = await fetchJson<Array<{ feedback_id: number; status: string; assigned_team: string | null }>>({
          upstream: 'Supabase', url: ticketUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log,
        });
        const tickets = ticketResult.data ?? [];
        if (team) intersect(tickets.filter(row => row.assigned_team === team).map(row => Number(row.feedback_id)));
        if (status === 'resolved') intersect(tickets.filter(row => ['resolved', 'closed'].includes(row.status)).map(row => Number(row.feedback_id)));
        if (status === 'open') {
          const resolvedIds = tickets.filter(row => ['resolved', 'closed'].includes(row.status)).map(row => Number(row.feedback_id));
          const openIds = tickets.filter(row => ['open', 'in_progress', 'waiting'].includes(row.status)).map(row => Number(row.feedback_id));
          if (team) intersect(openIds);
          else if (resolvedIds.length) query.set('id', 'not.in.(' + [...new Set(resolvedIds)].join(',') + ')');
        }
      }

      if (matching.value !== null) {
        if (matching.value.length === 0) return { body: { feedbacks: [], pagination: { limit: rawLimit, offset: rawOffset, nextOffset: null, hasMore: false }, persistedTo: 'supabase' } };
        query.set('id', 'in.(' + matching.value.join(',') + ')');
      }
    }

    const endpoint = supabaseUrl + '/rest/v1/' + encodeURIComponent(optionalEnv('SUPABASE_FEEDBACK_TABLE') ?? 'feedback') + '?' + query.toString();
    const result = await fetchJson<FeedbackRow[]>({
      upstream: 'Supabase',
      url: endpoint,
      method: 'GET',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey },
      deadlineAt,
      log,
    });
    if (!Array.isArray(result.data)) {
      throw new AppError(502, 'FEEDBACK_STORAGE_INVALID_RESPONSE', 'Feedback storage returned an invalid response.', { retryable: true });
    }
    const hasMore = result.data.length > rawLimit;
    const rows = result.data.slice(0, rawLimit);
    // Fetch the organization-wide category catalog separately from the paginated result.
    const categoryUrl = supabaseUrl + '/rest/v1/' + encodeURIComponent(optionalEnv('SUPABASE_FEEDBACK_TABLE') ?? 'feedback') + '?' + new URLSearchParams({
      organization_id: 'eq.' + identity.orgId,
      select: 'category',
      category: 'not.is.null',
      order: 'category.asc',
      limit: '1000',
    }).toString();
    const categoryResult = await fetchJson<Array<{ category: string | null }>>({
      upstream: 'Supabase', url: categoryUrl,
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log,
    });
    const categories = [...new Set((categoryResult.data ?? [])
      .map((row) => row.category?.trim())
      .filter((value): value is string => Boolean(value)))].sort((a, b) => a.localeCompare(b));
    log.info('feedback.list.success', { organizationId: identity.orgId, count: rows.length, categoryCount: categories.length, offset: rawOffset, hasMore });
    return {
      body: {
        feedbacks: rows.map((row) => ({
          id: String(row.id),
          source: row.source,
          channel: row.channel,
          externalId: row.external_id,
          author: { name: row.author_name, handle: row.author_handle ?? undefined },
          text: row.text,
          subject: row.subject ?? undefined,
          url: row.url ?? undefined,
          metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {},
          createdAt: row.created_at,
          receivedAt: row.received_at,
          sentiment: row.sentiment_label,
          sentimentScore: Number(row.sentiment_score),
          category: row.category,
          topics: Array.isArray(row.topics) ? row.topics : [],
          urgency: row.urgency_level === 'critical' ? 'high' : row.urgency_level,
          urgencyScore: Number(row.urgency_score),
          urgencyReasons: Array.isArray(row.urgency_reasons) ? row.urgency_reasons : [],
          confidence: Number(row.confidence),
          summary: row.summary,
          analysisModel: row.analysis_model,
          analysisSchemaVersion: row.analysis_schema_version ?? undefined,
          analysisDetails: row.analysis_details ?? undefined,
          replyStatus: row.reply_status,
        })),
        categories,
        pagination: { limit: rawLimit, offset: rawOffset, nextOffset: hasMore ? rawOffset + rows.length : null, hasMore },
        persistedTo: 'supabase',
      },
    };
  },
});
