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

    const sourceValues = url.searchParams.get('source')?.split(',').map(value => value.trim()).filter(Boolean) ?? [];
    const uniqueSources = [...new Set(sourceValues)];
    if (uniqueSources.length > 20 || uniqueSources.some(value => !/^[a-z0-9_-]{1,40}$/i.test(value))) throw badRequest('INVALID_SOURCE', 'The source parameter is invalid.');
    if (uniqueSources.length === 1) query.set('source', 'eq.' + uniqueSources[0]);
    else if (uniqueSources.length > 1) query.set('source', 'in.(' + uniqueSources.join(',') + ')');
    const parseMulti = (key: string, allowed: string[], max = 20) => {
      const raw = url.searchParams.get(key);
      if (!raw) return [];
      const values = [...new Set(raw.split(',').map(value => value.trim()).filter(Boolean))];
      if (!values.length || values.length > max || values.some(value => !allowed.includes(value))) throw badRequest('INVALID_' + key.toUpperCase(), 'The ' + key + ' filter is invalid.');
      return values;
    };
    const sentimentValues = parseMulti('sentiment', ['positive','neutral','negative','mixed']);
    if (sentimentValues.length === 1) query.set('sentiment_label', 'eq.' + sentimentValues[0]);
    else if (sentimentValues.length > 1) query.set('sentiment_label', 'in.(' + sentimentValues.join(',') + ')');
    const urgencyValues = parseMulti('urgency', ['low','medium','high']);
    if (urgencyValues.length) {
      const expanded = [...new Set(urgencyValues.flatMap(value => value === 'high' ? ['high','critical'] : [value]))];
      query.set('urgency_level', expanded.length === 1 ? 'eq.' + expanded[0] : 'in.(' + expanded.join(',') + ')');
    }
    const rawCategories = url.searchParams.get('category');
    if (rawCategories) {
      const categories = [...new Set(rawCategories.split(',').map(value => value.trim()).filter(Boolean))];
      if (!categories.length || categories.length > 50 || categories.some(value => value.length > 80 || /[\\,().:*%*_'"]/g.test(value))) throw badRequest('INVALID_CATEGORY', 'The category filter is invalid.');
      query.set('category', categories.length === 1 ? 'eq.' + categories[0] : 'in.(' + categories.join(',') + ')');
    }
    const intentValues = parseMulti('intent', ['complaint','question','praise','feature_request','cancellation','other']);
    if (intentValues.length === 1) query.set('analysis_details->intent->>label', 'eq.' + intentValues[0]);
    else if (intentValues.length > 1) query.set('analysis_details->intent->>label', 'in.(' + intentValues.join(',') + ')');
    const since = url.searchParams.get('since');
    if (since) {
      const timestamp = Date.parse(since);
      if (!Number.isFinite(timestamp)) throw badRequest('INVALID_DATE', 'The since parameter must be a valid ISO date.');
      // Inbox period is based on received_at, not the later analysis/creation timestamp.
      query.set('received_at', 'gte.' + new Date(timestamp).toISOString());
    }

    const actionValues = parseMulti('action', ['ticket','reply_saved','resolved','escalated','assigned','roadmap']);
    const statusValues = parseMulti('status', ['open','resolved']);
    const teamValues = parseMulti('team', ['product','engineering','support','design']);
    if (actionValues.length || statusValues.length || teamValues.length) {
      const matching = { value: null as number[] | null };
      const intersect = (ids: number[]) => { const unique = [...new Set(ids.filter(Number.isSafeInteger))]; matching.value = matching.value === null ? unique : matching.value.filter(id => unique.includes(id)); };
      const union = (...groups: number[][]) => [...new Set(groups.flat())];
      if (actionValues.length) {
        const stateUrl = supabaseUrl + '/rest/v1/inbox_feedback_state?' + new URLSearchParams({ organization_id: 'eq.' + identity.orgId, select: 'feedback_id,ticket_reference,assigned_team,assigned_user_id,is_escalated,is_roadmap,is_resolved' }).toString();
        const stateResult = await fetchJson<Array<{ feedback_id: number; ticket_reference: string | null; assigned_team: string | null; assigned_user_id: string | null; is_escalated: boolean; is_roadmap: boolean; is_resolved: boolean }>>({ upstream: 'Supabase', url: stateUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log });
        const states = stateResult.data ?? [];
        const actionIds = actionValues.map(action => action === 'reply_saved' ? null : states.filter(row => action === 'ticket' ? Boolean(row.ticket_reference) : action === 'resolved' ? row.is_resolved === true : action === 'escalated' ? row.is_escalated === true : action === 'assigned' ? Boolean(row.assigned_team || row.assigned_user_id) : row.is_roadmap === true).map(row => Number(row.feedback_id)));
        if (actionValues.includes('reply_saved')) {
          const replyUrl = supabaseUrl + '/rest/v1/inbox_replies?' + new URLSearchParams({ organization_id: 'eq.' + identity.orgId, status: 'eq.draft', reply_type: 'eq.manual', select: 'feedback_id' }).toString();
          const replyResult = await fetchJson<Array<{ feedback_id: number }>>({ upstream: 'Supabase', url: replyUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log });
          actionIds[actionValues.indexOf('reply_saved')] = (replyResult.data ?? []).map(row => Number(row.feedback_id));
        }
        intersect(union(...actionIds.filter((ids): ids is number[] => ids !== null)));
      }
      if (statusValues.length || teamValues.length) {
        const ticketUrl = supabaseUrl + '/rest/v1/inbox_tickets?' + new URLSearchParams({ organization_id: 'eq.' + identity.orgId, select: 'feedback_id,status,assigned_team' }).toString();
        const ticketResult = await fetchJson<Array<{ feedback_id: number; status: string; assigned_team: string | null }>>({ upstream: 'Supabase', url: ticketUrl, headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey }, deadlineAt, log });
        const tickets = ticketResult.data ?? [];
        if (teamValues.length) intersect(tickets.filter(row => teamValues.includes(row.assigned_team ?? '')).map(row => Number(row.feedback_id)));
        if (statusValues.length === 1 && statusValues[0] === 'resolved') {
          intersect(tickets.filter(row => ['resolved','closed'].includes(row.status) && (!teamValues.length || teamValues.includes(row.assigned_team ?? ''))).map(row => Number(row.feedback_id)));
        } else if (statusValues.length === 1 && statusValues[0] === 'open') {
          const resolvedIds = tickets.filter(row => ['resolved','closed'].includes(row.status)).map(row => Number(row.feedback_id));
          if (teamValues.length) intersect(tickets.filter(row => ['open','in_progress','waiting'].includes(row.status) && teamValues.includes(row.assigned_team ?? '')).map(row => Number(row.feedback_id)));
          else if (resolvedIds.length) query.set('id', 'not.in.(' + [...new Set(resolvedIds)].join(',') + ')');
        } else if (statusValues.length > 1 && teamValues.length) {
          intersect(tickets.filter(row => teamValues.includes(row.assigned_team ?? '')).map(row => Number(row.feedback_id)));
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
