import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyKnowledgeDomains,
  KNOWLEDGE_FRAMEWORK_AI_GUIDANCE,
  KNOWLEDGE_FRAMEWORK_CONCEPTS,
  KNOWLEDGE_FRAMEWORK_DOMAINS,
  KNOWLEDGE_FRAMEWORK_VERSION,
} from '../../server/lib/knowledge-framework.ts';

test('framework defines the six approved domains with stable identifiers and bilingual labels', () => {
  assert.equal(KNOWLEDGE_FRAMEWORK_DOMAINS.length, 6);
  assert.deepEqual(KNOWLEDGE_FRAMEWORK_DOMAINS.map((domain) => domain.id), [
    'customer_experience', 'product_ux', 'creators_communities',
    'employee_experience', 'commerce_services', 'health_patients',
  ]);
  for (const domain of KNOWLEDGE_FRAMEWORK_DOMAINS) {
    assert.ok(domain.label.length > 0);
    assert.ok(domain.labelPt.length > 0);
    assert.ok(domain.synonyms.length > 0);
  }
  assert.equal(KNOWLEDGE_FRAMEWORK_VERSION, '1.0.0');
});

test('domain classification normalizes Portuguese accents and recognizes bilingual terminology', () => {
  assert.equal(classifyKnowledgeDomains('experiência do paciente')[0]?.domainId, 'health_patients');
  assert.equal(classifyKnowledgeDomains('product feedback and usability')[0]?.domainId, 'product_ux');
  assert.equal(classifyKnowledgeDomains('criadores de conteúdo e audiência')[0]?.domainId, 'creators_communities');
  assert.equal(classifyKnowledgeDomains('clima organizacional dos funcionários')[0]?.domainId, 'employee_experience');
  assert.equal(classifyKnowledgeDomains('comércio eletrônico e checkout')[0]?.domainId, 'commerce_services');
  assert.equal(classifyKnowledgeDomains('customer journey and customer support')[0]?.domainId, 'customer_experience');
  assert.equal(classifyKnowledgeDomains('customer satisfaction survey')[0]?.domainId, 'customer_experience');
});

test('unknown text remains unclassified instead of being mislabeled irrelevant', () => {
  assert.deepEqual(classifyKnowledgeDomains(''), []);
  assert.deepEqual(classifyKnowledgeDomains('um assunto sem termos da taxonomia'), []);
});

test('overlapping domain signals are retained instead of forcing one classification', () => {
  const matches = classifyKnowledgeDomains('customer feedback about product usability and customer satisfaction');
  assert.ok(matches.some((match) => match.domainId === 'customer_experience'));
  assert.ok(matches.some((match) => match.domainId === 'product_ux'));
});

test('engagement remains ambiguous across creator and employee domains', () => {
  const matches = classifyKnowledgeDomains('engagement and engajamento');
  assert.ok(matches.some((match) => match.domainId === 'creators_communities'));
  assert.ok(matches.some((match) => match.domainId === 'employee_experience'));
});

test('explicit audience context resolves engagement to creators and communities', () => {
  const matches = classifyKnowledgeDomains('audience engagement and creator community feedback');
  assert.ok(matches.some((match) => match.domainId === 'creators_communities'));
  assert.ok(!matches.some((match) => match.domainId === 'employee_experience'));
});

test('explicit workforce context resolves engagement to employee experience', () => {
  const matches = classifyKnowledgeDomains('employee engagement and workforce feedback');
  assert.ok(matches.some((match) => match.domainId === 'employee_experience'));
  assert.ok(!matches.some((match) => match.domainId === 'creators_communities'));
});

test('metric concepts retain distinct definitions and contextual cautions', () => {
  const byId = new Map(KNOWLEDGE_FRAMEWORK_CONCEPTS.map((concept) => [concept.id, concept]));
  assert.match(byId.get('nps')?.note ?? '', /not a synonym for satisfaction/i);
  assert.match(byId.get('csat')?.note ?? '', /do not treat it as interchangeable with NPS or CES/i);
  assert.match(byId.get('ces')?.note ?? '', /not a direct synonym/i);
  assert.match(byId.get('engagement')?.note ?? '', /Ambiguous without context/i);
});

test('AI guidance enforces evidence boundaries, metadata caution and non-generalization of healthcare', () => {
  assert.match(KNOWLEDGE_FRAMEWORK_AI_GUIDANCE, /never as proof/i);
  assert.match(KNOWLEDGE_FRAMEWORK_AI_GUIDANCE, /Metadata-only/i);
  assert.match(KNOWLEDGE_FRAMEWORK_AI_GUIDANCE, /coverage gap/i);
  assert.match(KNOWLEDGE_FRAMEWORK_AI_GUIDANCE, /must not be generalized/i);
  assert.match(KNOWLEDGE_FRAMEWORK_AI_GUIDANCE, /NPS, CSAT and CES are distinct/i);
});
