import type { ReportsData } from '@/lib/reports';

type Locale = 'pt-BR' | 'en-US';
const copy = {
  'pt-BR': { title:'Relatório ClarithmIA', period:'Período', timezone:'Fuso horário', filters:'Filtros', source:'Fonte', channel:'Canal', sentiment:'Sentimento', category:'Categoria', metrics:'Indicadores', total:'Total de feedbacks', high:'Alta urgência', critical:'Críticos', nps:'NPS / satisfação', resolution:'Taxa de resolução', unavailable:'Indisponível', sentimentDist:'Distribuição de sentimento', channelDist:'Distribuição por canal', urgencyDist:'Distribuição de urgência', trend:'Tendência diária', positive:'Positivo', neutral:'Neutro', negative:'Negativo', count:'Quantidade', percent:'Percentual', date:'Data', none:'Nenhum', noData:'Sem dados para o período', generated:'Gerado em' },
  'en-US': { title:'ClarithmIA Report', period:'Period', timezone:'Time zone', filters:'Filters', source:'Source', channel:'Channel', sentiment:'Sentiment', category:'Category', metrics:'Metrics', total:'Total feedback', high:'High urgency', critical:'Critical', nps:'NPS / satisfaction', resolution:'Resolution rate', unavailable:'Unavailable', sentimentDist:'Sentiment distribution', channelDist:'Channel distribution', urgencyDist:'Urgency distribution', trend:'Daily trend', positive:'Positive', neutral:'Neutral', negative:'Negative', count:'Count', percent:'Percentage', date:'Date', none:'None', noData:'No data for this period', generated:'Generated at' },
} satisfies Record<Locale, Record<string,string>>;

function cell(value: unknown): string {
  let valueText = value == null ? '' : String(value);
  if (/^[\\s]*[=+@\\-\\t\\r]/.test(valueText)) valueText = "'" + valueText;
  return '"' + valueText.replace(/"/g, '""') + '"';
}
const row = (values: unknown[]) => values.map(cell).join(',');
const pct = (value: number | null) => value === null ? '' : String(value);

export function buildReportsCsv(data: ReportsData, locale: Locale = 'pt-BR'): string {
  const l = copy[locale];
  const sentiment = ['positive','neutral','negative'].map((key) => {
    const item = data.sentiment_distribution[key];
    return row([key === 'positive' ? l.positive : key === 'neutral' ? l.neutral : l.negative, item?.count ?? 0, pct(item?.percent ?? null)]);
  });
  const lines = [
    row([l.title]), row([l.period,data.period.from,data.period.to]), row([l.timezone,data.period.timezone]),
    row([l.filters]), row([l.source,data.filters.source ?? l.none]), row([l.channel,data.filters.channel ?? l.none]),
    row([l.sentiment,data.filters.sentiment ?? l.none]), row([l.category,data.filters.category ?? l.none]), '',
    row([l.metrics]), row([l.total,data.kpis.total_feedback]), row([l.high,data.kpis.high_urgency_count]),
    row([l.critical,data.kpis.critical_count]), row([l.nps,l.unavailable]), row([l.resolution,l.unavailable]), '',
    row([l.sentimentDist,l.count,l.percent]), ...sentiment, '',
    row([l.channelDist,l.count,l.percent]), ...data.channel_distribution.map(x=>row([x.channel,x.count,pct(x.percent)])), '',
    row([l.urgencyDist,l.count,l.percent]), ...data.urgency_distribution.map(x=>row([x.level,x.count,pct(x.percent)])), '',
    row([l.trend,l.date,l.total,l.positive,l.neutral,l.negative]),
    ...data.trend.map(x=>row([x.date,x.date,x.total,x.positive,x.neutral,x.negative])),
  ];
  return '\\uFEFF' + lines.join('\\r\\n');
}

function html(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch] ?? ch));
}
function table(headers: string[], rows: unknown[][], empty: string): string {
  if (!rows.length) return `<p class="empty">${html(empty)}</p>`;
  return `<table><thead><tr>${headers.map(x=>`<th>${html(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${html(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

export function buildReportsPrintHtml(data: ReportsData, filename: string, locale: Locale = 'pt-BR'): string {
  const l=copy[locale];
  const filters=[[l.source,data.filters.source??l.none],[l.channel,data.filters.channel??l.none],[l.sentiment,data.filters.sentiment??l.none],[l.category,data.filters.category??l.none]];
  const sentiment=['positive','neutral','negative'].map(k=>{const x=data.sentiment_distribution[k];return [k==='positive'?l.positive:k==='neutral'?l.neutral:l.negative,x?.count??0,pct(x?.percent??null)];});
  const metrics=[[l.total,data.kpis.total_feedback],[l.high,data.kpis.high_urgency_count],[l.critical,data.kpis.critical_count]];
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${html(l.title)}</title><style>
  @page{size:A4;margin:16mm}*{box-sizing:border-box}body{font:12px/1.5 Arial,sans-serif;color:#182326;margin:0}header{border-bottom:3px solid #8de7d2;padding-bottom:14px;margin-bottom:22px}h1{font-size:25px;margin:0 0 6px}h2{font-size:16px;margin:24px 0 8px;color:#183b39;break-after:avoid}.meta{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.card{border:1px solid #d8e1e0;border-radius:8px;padding:12px}.card strong{display:block;font-size:20px;margin-top:4px}table{width:100%;border-collapse:collapse;margin:8px 0 16px}tr{break-inside:avoid}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #e3e9e8}th{background:#eff5f4;color:#294341}.empty{padding:14px;border:1px solid #d8e1e0;border-radius:8px}footer{margin-top:28px;border-top:1px solid #d8e1e0;padding-top:8px;color:#718082;font-size:10px}@media print{h2{break-after:avoid}table,.card{break-inside:avoid}}
  </style></head><body><header><h1>${html(l.title)}</h1><p>${html(l.period)}: ${html(data.period.from)} — ${html(data.period.to)}</p></header>
  <section class="meta"><div><b>${html(l.timezone)}:</b> ${html(data.period.timezone)}</div><div><b>${html(l.filters)}:</b> ${html(filters.map(([k,v])=>k+': '+v).join(' · '))}</div></section>
  <h2>${html(l.metrics)}</h2><div class="cards">${metrics.map(([k,v])=>`<div class="card">${html(k)}<strong>${html(v)}</strong></div>`).join('')}</div>
  <p>${html(l.nps)}: ${html(l.unavailable)} · ${html(l.resolution)}: ${html(l.unavailable)}</p>
  <h2>${html(l.sentimentDist)}</h2>${table([l.sentiment,l.count,l.percent],sentiment,l.noData)}
  <h2>${html(l.channelDist)}</h2>${table([l.channel,l.count,l.percent],data.channel_distribution.map(x=>[x.channel,x.count,pct(x.percent)]),l.noData)}
  <h2>${html(l.urgencyDist)}</h2>${table([l.urgencyDist,l.count,l.percent],data.urgency_distribution.map(x=>[x.level,x.count,pct(x.percent)]),l.noData)}
  <h2>${html(l.trend)}</h2>${table([l.date,l.total,l.positive,l.neutral,l.negative],data.trend.map(x=>[x.date,x.total,x.positive,x.neutral,x.negative]),l.noData)}
  <footer>${html(l.generated)}: ${html(new Date().toLocaleString(locale))} · ${html(filename)}</footer>
  <script>window.addEventListener('load',()=>window.setTimeout(()=>window.print(),300));</script></body></html>`;
}

export function downloadReportsCsv(data: ReportsData, filename: string, locale: Locale = 'pt-BR'): void {
  const blob=new Blob([buildReportsCsv(data,locale)],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob); const a=document.createElement('a');
  a.href=url; a.download=filename+'.csv'; a.style.display='none'; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function openReportsPdf(data: ReportsData, filename: string, locale: Locale = 'pt-BR'): boolean {
  const target=window.open('','_blank');
  if(!target) return false;
  target.document.open(); target.document.write(buildReportsPrintHtml(data,filename,locale)); target.document.close();
  return true;
}
