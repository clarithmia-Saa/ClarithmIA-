import { useState } from 'react';
import { ChevronDown, ChevronUp, Network, ShieldCheck } from 'lucide-react';

type TopicEvidence = { feedback_id: number; created_at: string; excerpt: string };
type Topic = {
  key: string; label: string; feedback_count: number; active_days: number;
  first_seen: string; last_seen: string;
  sentiment: { positive: number; neutral: number; negative: number };
  evidence: TopicEvidence[];
};
type Props = { language: 'en' | 'pt'; data: { minimum_feedback: number; total_patterns: number; items: Topic[] } | null };

const count = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value);
const day = (value: string, locale: string) => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value));

export default function CollectiveTopics({ language, data }: Props) {
  const pt = language === 'pt';
  const [expanded, setExpanded] = useState<string | null>(null);
  const locale = pt ? 'pt-BR' : 'en-US';
  const labels = pt
    ? { kicker: 'INTELIGÊNCIA COLETIVA', title: 'Temas recorrentes', subtitle: 'Padrões sustentados por feedbacks distintos e evidências rastreáveis.', empty: 'Ainda não há recorrência suficiente para confirmar um padrão.', emptyHint: 'Um tema só aparece aqui quando reúne pelo menos {n} feedbacks distintos no período selecionado.', min: 'Mínimo', records: 'feedbacks', active: 'dias ativos', first: 'Primeiro registro', last: 'Mais recente', evidence: 'Evidências', positive: 'Positivos', neutral: 'Neutros', negative: 'Negativos', hide: 'Ocultar evidências', show: 'Ver evidências', note: 'Temas extraídos das análises individuais; temas semanticamente semelhantes ainda podem aparecer separados.' }
    : { kicker: 'COLLECTIVE INTELLIGENCE', title: 'Recurring themes', subtitle: 'Patterns supported by distinct feedback records and traceable evidence.', empty: 'There is not enough recurrence to confirm a pattern yet.', emptyHint: 'A theme appears here only after at least {n} distinct feedback records in the selected period.', min: 'Minimum', records: 'feedbacks', active: 'active days', first: 'First seen', last: 'Most recent', evidence: 'Evidence', positive: 'Positive', neutral: 'Neutral', negative: 'Negative', hide: 'Hide evidence', show: 'View evidence', note: 'Themes come from individual analyses; semantically similar themes may still appear separately.' };
  return <section className="panel dash-topics-panel">
    <div className="panel-header">
      <div><span className="panel-kicker">{labels.kicker}</span><h2>{labels.title}</h2><p className="dash-topics-subtitle">{labels.subtitle}</p></div>
      <span className="dash-panel-meta">{count(data?.total_patterns ?? 0, locale)} {pt ? 'padrões' : 'patterns'}</span>
    </div>
    {!data?.items.length ? <div className="dash-topics-empty">
      <Network size={22} />
      <div><strong>{labels.empty}</strong><span>{labels.emptyHint.replace('{n}', String(data?.minimum_feedback ?? 3))}</span></div>
    </div> : <div className="dash-topics-list">
      {data.items.map((topic) => {
        const isOpen = expanded === topic.key;
        return <article className="dash-topic" key={topic.key}>
          <div className="dash-topic-main">
            <div className="dash-topic-title"><strong>{topic.label}</strong><span>{count(topic.feedback_count, locale)} {labels.records}</span></div>
            <div className="dash-topic-meta"><span>{count(topic.active_days, locale)} {labels.active}</span><span>{labels.first}: {day(topic.first_seen, locale)}</span><span>{labels.last}: {day(topic.last_seen, locale)}</span></div>
            <div className="dash-topic-sentiment" aria-label={pt ? 'Distribuição de sentimento' : 'Sentiment distribution'}>
              <span className="positive" style={{ width: (topic.feedback_count ? topic.sentiment.positive / topic.feedback_count * 100 : 0) + '%' }} />
              <span className="neutral" style={{ width: (topic.feedback_count ? topic.sentiment.neutral / topic.feedback_count * 100 : 0) + '%' }} />
              <span className="negative" style={{ width: (topic.feedback_count ? topic.sentiment.negative / topic.feedback_count * 100 : 0) + '%' }} />
            </div>
            <div className="dash-topic-legend"><span>{labels.positive}: {count(topic.sentiment.positive, locale)}</span><span>{labels.neutral}: {count(topic.sentiment.neutral, locale)}</span><span>{labels.negative}: {count(topic.sentiment.negative, locale)}</span></div>
          </div>
          <button type="button" className="dash-topic-toggle" onClick={() => setExpanded(isOpen ? null : topic.key)} aria-expanded={isOpen}>
            {isOpen ? labels.hide : labels.show} {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {isOpen && <div className="dash-topic-evidence"><div className="dash-topic-evidence-title"><ShieldCheck size={14} />{labels.evidence}</div>
            {topic.evidence.map((item) => <blockquote key={item.feedback_id}><p>“{item.excerpt}”</p><small>#{item.feedback_id} · {day(item.created_at, locale)}</small></blockquote>)}
          </div>}
        </article>;
      })}
    </div>}
    <p className="dash-topics-note">{labels.note}</p>
  </section>;
}
