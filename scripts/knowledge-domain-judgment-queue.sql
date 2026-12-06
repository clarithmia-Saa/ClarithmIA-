-- ClarithmIA: human relevance-judgment queue across 20 domains
-- Read-only. Produces up to 5 candidates per query plus explicit coverage-gap rows.
-- No relevance grades are inferred. Review title + abstract before assigning 0..3.
-- Grade rubric: 3=direct, 2=partial, 1=weak, 0=irrelevant.
-- Candidate evidence is limited to indexed metadata/abstracts currently present.

with cases(id,domain,query_label,query) as (values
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
 select c.id query_id,c.domain,c.query_label,d.id document_id,d.title,d.doi,d.language,
 s.provider,s.name source_name,
 (d.abstract is not null and btrim(d.abstract)<>'') has_abstract,
 left(coalesce(d.abstract,''),1200) abstract_excerpt,
 greatest(ts_rank_cd(d.search_vector,c.query),
   coalesce(max(ts_rank_cd(k.search_vector,c.query)),0))::real score
 from cases c
 join public.knowledge_documents d on d.status='active'
 left join public.knowledge_sources s on s.id=d.source_id
 left join public.knowledge_chunks k on k.document_id=d.id and k.search_vector @@ c.query
 where numnode(c.query)>0 and (d.search_vector @@ c.query or k.id is not null)
 group by c.id,c.domain,c.query_label,d.id,d.title,d.doi,d.language,
 s.provider,s.name,d.abstract,d.search_vector,c.query
),
deduplicated as (
 select *,row_number() over(partition by query_id,
   coalesce(nullif(lower(btrim(doi)),''),lower(regexp_replace(title,'[^a-zA-Z0-9]+','','g')))
   order by score desc) duplicate_rank
 from matches
),
ranked as (
 select *,row_number() over(partition by query_id order by score desc,document_id) candidate_rank
 from deduplicated where duplicate_rank=1
),
queue as (
 select c.id query_id,c.domain,c.query_label,
 r.candidate_rank,r.document_id,r.title,r.doi,r.provider,r.source_name,r.language,
 r.has_abstract,r.abstract_excerpt,round(r.score::numeric,6) score,
 'needs_human_judgment'::text review_status
 from cases c join ranked r on r.query_id=c.id and r.candidate_rank<=5
),
gaps as (
 select c.id query_id,c.domain,c.query_label,
 null::bigint candidate_rank,null::uuid document_id,
 null::text title,null::text doi,null::text provider,null::text source_name,
 null::text language,false has_abstract,null::text abstract_excerpt,
 null::numeric score,'coverage_gap_no_match'::text review_status
 from cases c where not exists(select 1 from ranked r where r.query_id=c.id)
)
select * from queue
union all
select * from gaps
order by domain,query_id,candidate_rank nulls last;
