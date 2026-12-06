-- ClarithmIA Knowledge Warehouse: domain coverage diagnostic (20-query portfolio)
-- Read-only diagnostic; intentionally does not assign relevance labels.
-- Empty result sets are coverage gaps, not retrieval failures by themselves.
-- Run on TEST and PRIMARY and compare domain/query coverage.

with cases(id, domain, query_text, query) as (values
 ('cx-general','customer_experience','Customer experience',to_tsquery('simple','customer & experience')),
 ('cx-measurement','customer_experience','Customer experience measurement',to_tsquery('simple','customer & experience & (measure|measurement|metric)')),
 ('cx-journey','customer_experience','Customer journey',to_tsquery('simple','customer & experience & journey')),
 ('cx-loyalty','customer_experience','Customer loyalty and commitment',to_tsquery('simple','customer & experience & commitment')),
 ('cx-fintech','finance','Fintech customer experience',to_tsquery('simple','customer & experience & fintech')),
 ('cx-ai','technology','Customer experience and AI',to_tsquery('simple','customer & experience & (artificial|intelligence)')),
 ('cx-service-design','services','Service design',to_tsquery('simple','customer & experience & service & design')),
 ('cx-online','digital','Online customer experience',to_tsquery('simple','online & customer & experience')),
 ('cx-sustainability','customer_experience','Sustaining customer experience',to_tsquery('simple','sustain & customer & experience')),
 ('cx-management','customer_experience','Managing customer experience',to_tsquery('simple','managing & total & customer & experience')),
 ('ux-general','technology','User experience and usability',to_tsquery('simple','(user|usability) & experience')),
 ('product-feedback','product','Product feedback',to_tsquery('simple','product & feedback')),
 ('creator-audience','creator_economy','Creator audience engagement',to_tsquery('simple','creator & audience & engagement')),
 ('employee-experience','workplace','Employee experience',to_tsquery('simple','employee & experience')),
 ('customer-support','services','Customer support feedback',to_tsquery('simple','customer & (support|service) & feedback')),
 ('ecommerce','commerce','E-commerce experience',to_tsquery('simple','(online|digital) & shopping & experience')),
 ('patient-digital','health','Digital patient experience',to_tsquery('simple','patient & digital & experience')),
 ('patient-communication','health','Patient communication',to_tsquery('simple','patient & communication & satisfaction')),
 ('patient-quality','health','Patient service quality',to_tsquery('simple','patient & (satisfaction|experience) & (hospital|healthcare|service)')),
 ('patient-survey','health','Patient surveys and feedback',to_tsquery('simple','patient & (survey|feedback|comment)'))
),
matches as (
 select c.id,c.domain,d.id document_id,d.title,d.doi,
 greatest(ts_rank_cd(d.search_vector,c.query),
   coalesce(max(ts_rank_cd(k.search_vector,c.query)),0))::real score,
 bool_or(k.id is not null) has_matching_chunk
 from cases c
 join public.knowledge_documents d on d.status='active'
 left join public.knowledge_chunks k on k.document_id=d.id and k.search_vector @@ c.query
 where numnode(c.query)>0 and (d.search_vector @@ c.query or k.id is not null)
 group by c.id,c.domain,d.id,d.title,d.doi,d.search_vector,c.query
),
dedup as (
 select *,row_number() over(partition by id,
   coalesce(nullif(lower(btrim(doi)),''),lower(regexp_replace(title,'[^a-zA-Z0-9]+','','g')))
   order by score desc) duplicate_rank
 from matches
),
summary as (
 select c.id,c.domain,count(d.document_id) matched_documents,
 count(d.document_id) filter(where d.has_matching_chunk) matched_chunk_documents
 from cases c left join dedup d on d.id=c.id and d.duplicate_rank=1
 group by c.id,c.domain
),
top_results as (
 select id,document_id,title,doi,score,
 row_number() over(partition by id order by score desc,document_id) position
 from dedup where duplicate_rank=1
)
select s.id query_id,s.domain,s.matched_documents,s.matched_chunk_documents,
 coalesce(jsonb_agg(jsonb_build_object('position',t.position,'title',t.title,'doi',t.doi)
   order by t.position) filter(where t.position<=3),'[]'::jsonb) top_3
from summary s left join top_results t on t.id=s.id and t.position<=3
group by s.id,s.domain,s.matched_documents,s.matched_chunk_documents
order by s.domain,s.id;
