import { createLogger } from '../server/lib/logger.ts';
import { retrieveKnowledgeEvidence } from '../server/lib/knowledge.ts';

type QueryCase = {
  id: string;
  language: 'pt' | 'en';
  query: string;
  relevant: Record<string, number>;
};

const cases: QueryCase[] = [
  {
    id: 'en-customer-experience',
    language: 'en',
    query: 'customer experience',
    relevant: {
      'Customer experience modeling: from customer experience to service design': 3,
      'Understanding Customer Experience Throughout the Customer Journey': 3,
      'Exploring online customer experience: A systematic literature review and research agenda': 3,
      'Customer experience – a review and research agenda': 3,
      'Towards a Better Measure of Customer Experience': 3,
    },
  },
  {
    id: 'en-customer-journey',
    language: 'en',
    query: 'customer journey',
    relevant: {
      'Understanding Customer Experience Throughout the Customer Journey': 3,
      'Customer experience modeling: from customer experience to service design': 2,
      'Exploring online customer experience: A systematic literature review and research agenda': 2,
    },
  },
  {
    id: 'en-online-review',
    language: 'en',
    query: 'online customer experience review',
    relevant: {
      'Exploring online customer experience: A systematic literature review and research agenda': 3,
      'Customer experience – a review and research agenda': 2,
    },
  },
  {
    id: 'en-patient-satisfaction',
    language: 'en',
    query: 'patient satisfaction hospital service quality',
    relevant: {
      'A cross-sectional study on hospital support services quality from the perspective of patient experience.': 3,
      'Patient Experience with Phlebotomy and Laboratory Testing at a University Hospital: A Mixed-Methods Exploratory Study.': 3,
      'Did they listen? communication and information sharing as drivers of patient experience and satisfaction in Ghanaian hospitals.': 3,
      'How Organizational Accommodation Converts Continuity of Care into Equitable Patient Experience and Satisfaction.': 2,
    },
  },
  {
    id: 'en-patient-feedback',
    language: 'en',
    query: 'patient feedback',
    relevant: {
      'Patient experience in National digital health platforms: Evidence from patient-generated feedback in Saudi Arabia.': 3,
      'Patient Experience with Phlebotomy and Laboratory Testing at a University Hospital: A Mixed-Methods Exploratory Study.': 3,
      'Did they listen? communication and information sharing as drivers of patient experience and satisfaction in Ghanaian hospitals.': 2,
    },
  },
  {
    id: 'pt-customer-measurement',
    language: 'pt',
    query: 'como medir a experiência e satisfação do cliente',
    relevant: {
      'Towards a Better Measure of Customer Experience': 3,
      'Customer experience – a review and research agenda': 3,
      'Customer experience modeling: from customer experience to service design': 2,
    },
  },
  {
    id: 'pt-patient-quality',
    language: 'pt',
    query: 'satisfação de pacientes e qualidade dos serviços hospitalares',
    relevant: {
      'A cross-sectional study on hospital support services quality from the perspective of patient experience.': 3,
      'Patient Experience with Phlebotomy and Laboratory Testing at a University Hospital: A Mixed-Methods Exploratory Study.': 3,
      'Did they listen? communication and information sharing as drivers of patient experience and satisfaction in Ghanaian hospitals.': 2,
    },
  },
  {
    id: 'pt-digital-feedback',
    language: 'pt',
    query: 'feedback de pacientes em plataformas digitais',
    relevant: {
      'Patient experience in National digital health platforms: Evidence from patient-generated feedback in Saudi Arabia.': 3,
      'Identifying Diagnostic Breakdowns in Patient Experience Survey Comments Using Natural Language Processing: Evaluation Study.': 2,
    },
  },
  {
    id: 'pt-customer-journey',
    language: 'pt',
    query: 'jornada do cliente e experiência digital',
    relevant: {
      'Understanding Customer Experience Throughout the Customer Journey': 3,
      'Exploring online customer experience: A systematic literature review and research agenda': 2,
      'Customer experience in Fintech': 2,
    },
  },
];

type BenchmarkResult = {
  id: string;
  language: QueryCase['language'];
  query: string;
  resultCount: number;
  precisionAt5: number;
  recallAt5: number;
  reciprocalRank: number;
  ndcgAt5: number;
  topResults: string[];
  unmatchedJudgments: string[];
};

const topK = 5;
const organizationId = process.env.KNOWLEDGE_BENCHMARK_ORGANIZATION_ID ?? '';
const logger = createLogger({ task: 'knowledge-relevance-benchmark' }, { level: 'error', sink: () => undefined });

function normalizeTitle(title: string): string {
  return title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

if (normalizeTitle('Ação — CUSTOMER!') !== 'acao customer') {
  throw new Error('Benchmark title normalization self-check failed.');
}
function dcg(grades: number[]): number {
  return grades.reduce((sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2), 0);
}

function metrics(retrieved: string[], judgments: Record<string, number>) {
  const top = retrieved.slice(0, topK);
  const normalizedJudgments = new Map(Object.entries(judgments).map(([title, grade]) => [normalizeTitle(title), grade]));
  const grades = top.map((title) => normalizedJudgments.get(normalizeTitle(title)) ?? 0);
  const relevantCount = new Set(Object.entries(judgments).filter(([, grade]) => grade > 0).map(([title]) => normalizeTitle(title))).size;
  const firstRelevant = grades.findIndex((grade) => grade > 0);
  const ideal = Object.values(judgments).sort((a, b) => b - a).slice(0, topK);
  const idcg = dcg(ideal);
  return {
    precisionAt5: grades.filter((grade) => grade > 0).length / topK,
    recallAt5: relevantCount ? grades.filter((grade) => grade > 0).length / relevantCount : 0,
    reciprocalRank: firstRelevant < 0 ? 0 : 1 / (firstRelevant + 1),
    ndcgAt5: idcg ? dcg(grades) / idcg : 0,
  };
}

if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the target project before running the benchmark.');
}

const results: BenchmarkResult[] = [];
for (const item of cases) {
  const evidence = await retrieveKnowledgeEvidence(item.query, organizationId, Date.now() + 15_000, logger);
  const seen = new Set<string>();
  const uniqueEvidence = evidence.filter((entry) => {
    const key = entry.doi ? 'doi:' + entry.doi.toLowerCase() : 'title:' + normalizeTitle(entry.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const titles = uniqueEvidence.map((entry) => entry.title);
  results.push({
    id: item.id,
    language: item.language,
    query: item.query,
    resultCount: titles.length,
    ...metrics(titles, item.relevant),
    topResults: titles.slice(0, topK),
    unmatchedJudgments: Object.keys(item.relevant).filter((title) => !titles.some((found) => normalizeTitle(found) === normalizeTitle(title))),
  });
}

const byLanguage = (language: QueryCase['language']) => {
  const selected = results.filter((result) => result.language === language);
  const average = (key: 'precisionAt5' | 'recallAt5' | 'reciprocalRank' | 'ndcgAt5') =>
    selected.reduce((sum, result) => sum + result[key], 0) / Math.max(1, selected.length);
  return {
    queries: selected.length,
    precisionAt5: Number(average('precisionAt5').toFixed(4)),
    recallAt5: Number(average('recallAt5').toFixed(4)),
    mrr: Number(average('reciprocalRank').toFixed(4)),
    ndcgAt5: Number(average('ndcgAt5').toFixed(4)),
    zeroResultQueries: selected.filter((result) => result.resultCount === 0).length,
  };
};

console.log(JSON.stringify({
  benchmark: 'knowledge-relevance-v1',
  project: process.env.KNOWLEDGE_BENCHMARK_PROJECT ?? 'unspecified',
  topK,
  judgments: 'provisional title-level relevance grades; review before treating as a release gate',
  summary: { pt: byLanguage('pt'), en: byLanguage('en') },
  results,
}, null, 2));
