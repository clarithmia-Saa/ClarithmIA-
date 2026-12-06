/**
 * Lightweight, static domain taxonomy for knowledge diagnostics and AI guidance.
 * It is intentionally advisory: it does not change retrieval, ranking or persistence.
 */
export const KNOWLEDGE_FRAMEWORK_VERSION = '1.0.0' as const;

export const KNOWLEDGE_FRAMEWORK_DOMAINS = [
  {
    id: 'customer_experience',
    label: 'Customer Experience',
    labelPt: 'Experiência do Cliente',
    synonyms: [
      'customer experience', 'experiência do cliente', 'cx', 'customer journey',
      'jornada do cliente', 'customer support', 'suporte ao cliente',
      'atendimento ao cliente', 'satisfação do cliente', 'customer satisfaction', 'voz do cliente',
      'voice of the customer', 'nps', 'csat', 'ces',
    ],
    boundary: 'Customer-facing experience and service; do not assume every mention of support or service belongs here without context.',
  },
  {
    id: 'product_ux',
    label: 'Product and UX',
    labelPt: 'Produto e UX',
    synonyms: [
      'product feedback', 'feedback de produto', 'user experience', 'ux',
      'usability', 'usabilidade', 'interface', 'onboarding', 'feature request',
      'solicitação de funcionalidade', 'product design', 'design de produto',
      'user research', 'pesquisa com usuários',
    ],
    boundary: 'Product usage, design and usability; distinguish product feedback from general customer satisfaction.',
  },
  {
    id: 'creators_communities',
    label: 'Creators and Communities',
    labelPt: 'Criadores e Comunidades',
    synonyms: [
      'creator economy', 'content creator', 'criador de conteúdo', 'criadores de conteúdo',
      'audience', 'audiência', 'followers', 'seguidores', 'subscribers', 'inscritos',
      'viewers', 'espectadores', 'online community', 'comunidade online',
      'community feedback', 'feedback da comunidade', 'engagement', 'engajamento',
    ],
    boundary: 'Audience, creator and community experience; engagement may refer to an audience or a workforce and must be interpreted in context.',
  },
  {
    id: 'employee_experience',
    label: 'Employee Experience',
    labelPt: 'Experiência do Colaborador',
    synonyms: [
      'employee experience', 'experiência do colaborador', 'employee engagement',
      'engajamento dos funcionários', 'engagement', 'engajamento', 'clima organizacional', 'workplace',
      'ambiente de trabalho', 'workforce', 'equipe interna', 'funcionários',
      'colaboradores', 'internal feedback', 'feedback interno',
    ],
    boundary: 'Internal workforce and workplace experience; do not confuse employee engagement with audience engagement.',
  },
  {
    id: 'commerce_services',
    label: 'Commerce and Services',
    labelPt: 'Comércio e Serviços',
    synonyms: [
      'ecommerce', 'e-commerce', 'comércio eletrônico', 'retail', 'varejo',
      'checkout', 'compra online', 'pedido', 'pedidos', 'entrega de produtos',
      'delivery', 'merchant', 'comércio', 'serviços financeiros',
      'financial services',
    ],
    boundary: 'Purchasing, retail, transactions and service delivery; a delivery or service mention alone may need more context.',
  },
  {
    id: 'health_patients',
    label: 'Health and Patients',
    labelPt: 'Saúde e Pacientes',
    synonyms: [
      'patient experience', 'experiência do paciente', 'patient feedback',
      'feedback de pacientes', 'healthcare', 'health care', 'saúde',
      'paciente', 'pacientes', 'hospital', 'clinical care', 'cuidado clínico',
      'serviço de saúde', 'serviços de saúde',
    ],
    boundary: 'Healthcare and patient experience; medical context is not evidence about general business support or customer experience.',
  },
] as const;

export const KNOWLEDGE_FRAMEWORK_CONCEPTS = [
  {
    id: 'feedback',
    label: 'Feedback',
    synonyms: ['feedback', 'retorno', 'comentário', 'comentários', 'avaliação', 'review'],
    note: 'Generic concept; identify the speaker, subject and context before assigning a domain.',
  },
  {
    id: 'customer',
    label: 'Customer',
    synonyms: ['customer', 'client', 'cliente', 'consumidor', 'consumer'],
    note: 'Not interchangeable with employee, patient, audience member or community member.',
  },
  {
    id: 'employee',
    label: 'Employee',
    synonyms: ['employee', 'staff', 'worker', 'funcionário', 'funcionária', 'colaborador'],
    note: 'Workforce actor; distinguish from customers and creators’ audiences.',
  },
  {
    id: 'patient',
    label: 'Patient',
    synonyms: ['patient', 'paciente', 'doente'],
    note: 'Healthcare actor; healthcare findings do not automatically generalize to other services.',
  },
  {
    id: 'audience',
    label: 'Audience',
    synonyms: ['audience', 'viewer', 'follower', 'audiência', 'espectador', 'seguidor'],
    note: 'Creator/community actor; distinguish from an employee audience or internal workforce.',
  },
  {
    id: 'nps',
    label: 'Net Promoter Score',
    synonyms: ['nps', 'net promoter score'],
    note: 'A loyalty/recommendation metric; not a synonym for satisfaction or a direct measure of sentiment.',
  },
  {
    id: 'csat',
    label: 'Customer Satisfaction Score',
    synonyms: ['csat', 'customer satisfaction score', 'índice de satisfação do cliente'],
    note: 'A satisfaction measure; do not treat it as interchangeable with NPS or CES.',
  },
  {
    id: 'ces',
    label: 'Customer Effort Score',
    synonyms: ['ces', 'customer effort score', 'esforço do cliente'],
    note: 'An effort measure; not a direct synonym for satisfaction, loyalty or sentiment.',
  },
  {
    id: 'engagement',
    label: 'Engagement',
    synonyms: ['engagement', 'engajamento'],
    note: 'Ambiguous without context: may refer to an audience/community or to employees.',
  },
] as const;

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function containsPhrase(text: string, phrase: string): boolean {
  const normalizedPhrase = normalize(phrase);
  return normalizedPhrase.length > 0 && (' ' + text + ' ').includes(' ' + normalizedPhrase + ' ');
}

/** Returns diagnostic matches only; an empty result means unknown, not irrelevant. */
export function classifyKnowledgeDomains(input: string): Array<{
  domainId: typeof KNOWLEDGE_FRAMEWORK_DOMAINS[number]['id'];
  label: string;
  labelPt: string;
  score: number;
  matchedTerms: string[];
}> {
  const normalized = ' ' + normalize(input) + ' ';
  if (normalized.trim().length === 0) return [];
  const audienceContext = [
    'audience', 'audiência', 'creator', 'content creator', 'criador', 'criadores',
    'follower', 'seguidores', 'subscriber', 'inscritos', 'viewer', 'espectadores',
    'community', 'comunidade',
  ].some((term) => containsPhrase(normalized, term));
  const workforceContext = [
    'employee', 'employees', 'staff', 'worker', 'workforce', 'funcionário',
    'funcionários', 'colaborador', 'colaboradores', 'workplace',
    'clima organizacional', 'equipe interna',
  ].some((term) => containsPhrase(normalized, term));

  return KNOWLEDGE_FRAMEWORK_DOMAINS.map((domain) => {
    let matchedTerms = domain.synonyms.filter((term) => containsPhrase(normalized, term));
    if (audienceContext && !workforceContext && domain.id === 'employee_experience') {
      matchedTerms = matchedTerms.filter((term) => !['engagement', 'engajamento'].includes(term));
    }
    if (workforceContext && !audienceContext && domain.id === 'creators_communities') {
      matchedTerms = matchedTerms.filter((term) => !['engagement', 'engajamento'].includes(term));
    }
    return {
      domainId: domain.id,
      label: domain.label,
      labelPt: domain.labelPt,
      score: matchedTerms.length,
      matchedTerms: [...matchedTerms],
    };
  }).filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score || a.domainId.localeCompare(b.domainId));
}

export const KNOWLEDGE_FRAMEWORK_AI_GUIDANCE = [
  'Knowledge Framework Lite (advisory taxonomy v' + KNOWLEDGE_FRAMEWORK_VERSION + '): use domain labels and bilingual synonyms as a lightweight vocabulary aid, never as proof or as a substitute for the supplied evidence.',
  'The six domains are Customer Experience, Product and UX, Creators and Communities, Employee Experience, Commerce and Services, and Health and Patients. A text may belong to more than one domain; do not force a single label when context overlaps.',
  'Resolve the actor and context before interpreting terms: customer, employee, patient and audience member are distinct roles. “Engagement/engajamento” is ambiguous between audience/community and workforce. “Support/suporte” and “service/serviço” require context.',
  'NPS, CSAT and CES are distinct measures: NPS concerns recommendation/loyalty, CSAT satisfaction, and CES effort. Never use them as synonyms or infer a score when it was not supplied.',
  'Use direct evidence for domain assignment. Metadata-only bibliographic records support only cautious relevance judgments; do not imply the abstract or full text was read. An unmatched query is unknown/coverage gap, not evidence of irrelevance.',
  'Healthcare or patient studies may inform healthcare questions but must not be generalized as direct evidence about generic business customer support. Do not infer domain, actor, cause or population from a weak lexical match.',
].join(' ');
