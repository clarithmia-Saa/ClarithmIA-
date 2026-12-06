-- ClarithmIA Warehouse: non-medical positive and hard-negative controls
-- Read-only diagnostic. Execute independently on TEST and PRIMARY.
-- Grades are provisional title/abstract judgments, not human ground truth.
-- 3=direct, 2=partial, 1=adjacent/weak, 0=irrelevant to the specific query.
-- Unjudged results remain NULL. No schema, data, RPC or production retrieval changes.

with cases(id,query) as (values
 ('cx-general',to_tsquery('simple','customer & experience')),
 ('cx-journey',to_tsquery('simple','customer & journey')),
 ('cx-measurement',to_tsquery('simple','customer & experience & (measure|measurement|metric)')),
 ('cx-support',to_tsquery('simple','customer & (support|service) & feedback')),
 ('product-feedback',to_tsquery('simple','product & feedback'))
), judgments(query_id,doi,grade,reason) as (values
 ('cx-general','10.1108/09564231211248453',3,'CX/service design title; metadata-only'),
 ('cx-general','10.1509/jm.15.0420',3,'Customer journey and experience title; metadata-only'),
 ('cx-general','10.1111/ijcs.12966',3,'Online customer experience review title; metadata-only'),
 ('cx-general','10.2501/ijmr-2013-021',3,'Customer experience measurement title; metadata-only'),
 ('cx-general','10.1093/jalm/jfag165',0,'Hospital phlebotomy study; explicit non-business context in abstract'),
 ('cx-journey','10.1509/jm.15.0420',3,'Customer journey title; metadata-only'),
 ('cx-journey','10.1111/ijcs.12966',2,'Online customer experience, partial journey relevance; metadata-only'),
 ('cx-journey','10.1093/jalm/jfag165',0,'Hospital phlebotomy study; not a general customer journey source'),
 ('cx-measurement','10.2501/ijmr-2013-021',3,'Customer experience measurement title; metadata-only'),
 ('cx-measurement','10.1093/jalm/jfag165',0,'NPS/CES in a hospital laboratory; adjacent but not general CX measurement'),
 ('cx-support','10.1093/jalm/jfag165',1,'Adjacent health-service feedback; not generic customer support'),
 ('cx-support','10.1108/09564231211248453',0,'Service design/CX model, not support-feedback evidence')
), ranked as (
 select c.id,d.id document_id,d.title,d.doi,
 greatest(ts_rank_cd(d.search_vector,c.query),coalesce(max(ts_rank_cd(k.search_vector,c.query)),0)) score,
 bool_or(k.id is not null) has_chunk
 from cases c join public.knowledge_documents d on d.status='active' and d.scope in ('global','operational')
 left join public.knowledge_chunks k on k.document_id=d.id and k.search_vector @@ c.query
 where numnode(c.query)>0 and (d.search_vector @@ c.query or k.id is not null)
 group by c.id,d.id,d.title,d.doi,d.search_vector,c.query
), dedup as (
 select *,row_number() over(partition by id,coalesce(nullif(lower(btrim(doi)),''),lower(regexp_replace(title,'[^a-zA-Z0-9]+','','g'))) order by score desc) dup
 from ranked
), top5 as (
 select *,row_number() over(partition by id order by score desc,document_id) pos from dedup where dup=1
)
select c.id query_id,count(t.pos) results_at_5,
 count(*) filter(where j.grade>0) relevant_at_5,
 count(*) filter(where j.grade=0) explicit_negative_at_5,
 count(*) filter(where t.pos is not null and j.grade is null) unjudged_at_5,
 coalesce(jsonb_agg(jsonb_build_object('rank',t.pos,'doi',t.doi,'title',t.title,'grade',j.grade,'reason',j.reason,'has_chunk',t.has_chunk) order by t.pos) filter(where t.pos<=5),'[]'::jsonb) top_results
from cases c left join top5 t on t.id=c.id and t.pos<=5
left join judgments j on j.query_id=c.id and lower(j.doi)=lower(t.doi)
group by c.id order by c.id;
