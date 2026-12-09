import type { ReportsData } from '@/lib/reports';

type Locale = 'pt-BR' | 'en-US';
const copy = {
  'pt-BR': { title:'Relatório ClarithmIA', period:'Período', timezone:'Fuso horário', filters:'Filtros', source:'Origem', channel:'Canal', sentiment:'Sentimento', category:'Categoria', metrics:'Indicadores', total:'Total de feedbacks', high:'Alta urgência', critical:'Críticos', nps:'NPS / satisfação', resolution:'Taxa de resolução', unavailable:'Indisponível', sentimentDist:'Distribuição de sentimento', channelDist:'Distribuição por canal', urgencyDist:'Distribuição de urgência', trend:'Tendência diária', positive:'Positivo', neutral:'Neutro', negative:'Negativo', count:'Quantidade', percent:'Percentual', date:'Data', none:'Nenhum', noData:'Nenhum feedback encontrado no período', generated:'Gerado em', section:'Seção', indicator:'Indicador', value:'Detalhes', status:'Status dos dados' },
  'en-US': { title:'ClarithmIA Report', period:'Period', timezone:'Time zone', filters:'Filters', source:'Source', channel:'Channel', sentiment:'Sentiment', category:'Category', metrics:'Metrics', total:'Total feedback', high:'High urgency', critical:'Critical', nps:'NPS / satisfaction', resolution:'Resolution rate', unavailable:'Unavailable', sentimentDist:'Sentiment distribution', channelDist:'Channel distribution', urgencyDist:'Urgency distribution', trend:'Daily trend', positive:'Positive', neutral:'Neutral', negative:'Negative', count:'Count', percent:'Percentage', date:'Date', none:'None', noData:'No feedback found for this period', generated:'Generated at', section:'Section', indicator:'Indicator', value:'Details', status:'Data status' },
} satisfies Record<Locale, Record<string,string>>;

function cell(value: unknown): string {
  let valueText = value == null ? '' : String(value);
  if (/^[\s]*[=+@\-\t\r]/.test(valueText)) valueText = "'" + valueText;
  return '"' + valueText.replace(/"/g, '""') + '"';
}
const row = (values: unknown[], delimiter: string) => values.map(cell).join(delimiter);
const pct = (value: number | null, locale: Locale) => value === null ? '' : new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(value) + '%';

export function buildReportsCsv(data: ReportsData, locale: Locale = 'pt-BR'): string {
  const l = copy[locale];
  const delimiter = locale === 'pt-BR' ? ';' : ',';
  const lines: string[] = [`sep=${delimiter}`, row([l.section,l.indicator,l.count,l.percent,l.value],delimiter)];
  const add = (section: string, indicator: string, count: unknown = '', percent: unknown = '', details: unknown = '') => {
    lines.push(row([section,indicator,count,percent,details],delimiter));
  };

  add(l.period,l.period,'','',`${data.period.from} — ${data.period.to}`);
  add(l.period,l.timezone,'','',data.period.timezone);
  add(l.filters,l.source,'','',data.filters.source ?? l.none);
  add(l.filters,l.channel,'','',data.filters.channel ?? l.none);
  add(l.filters,l.sentiment,'','',data.filters.sentiment ?? l.none);
  add(l.filters,l.category,'','',data.filters.category ?? l.none);
  add(l.metrics,l.total,data.kpis.total_feedback);
  add(l.metrics,l.high,data.kpis.high_urgency_count);
  add(l.metrics,l.critical,data.kpis.critical_count);
  add(l.metrics,l.nps,'','',l.unavailable);
  add(l.metrics,l.resolution,'','',data.inbox_resolution.resolution_rate_tracked_percent === null ? l.unavailable : pct(data.inbox_resolution.resolution_rate_tracked_percent,locale));
  add(l.metrics,locale === 'pt-BR' ? 'Feedbacks acompanhados no Inbox' : 'Inbox tracked feedback',data.inbox_resolution.tracked_feedback_count);
  add(l.metrics,locale === 'pt-BR' ? 'Feedbacks resolvidos no Inbox' : 'Inbox resolved feedback',data.inbox_resolution.resolved_feedback_count);
  add(l.metrics,locale === 'pt-BR' ? 'Mediana de resolução (horas)' : 'Median resolution (hours)',data.inbox_resolution.median_resolution_hours ?? '');
  for (const [key,label] of [['total',locale === 'pt-BR' ? 'Tickets totais' : 'Total tickets'],['open',locale === 'pt-BR' ? 'Tickets abertos' : 'Open tickets'],['in_progress',locale === 'pt-BR' ? 'Em andamento' : 'In progress'],['waiting',locale === 'pt-BR' ? 'Aguardando' : 'Waiting'],['resolved',locale === 'pt-BR' ? 'Tickets resolvidos' : 'Resolved tickets'],['closed',locale === 'pt-BR' ? 'Tickets encerrados' : 'Closed tickets']] as const) add(locale === 'pt-BR' ? 'Ciclo de tickets' : 'Ticket lifecycle',label,data.tickets[key]);

  if (data.kpis.total_feedback <= 0) {
    add(l.status,l.status,'','','' + l.noData);
  } else {
    for (const [key,label] of [['positive',l.positive],['neutral',l.neutral],['negative',l.negative],['mixed',locale === 'pt-BR' ? 'Misto' : 'Mixed']] as const) {
      const item=data.sentiment_distribution[key];
      add(l.sentimentDist,label,item?.count ?? 0,pct(item?.percent ?? null,locale));
    }
    for (const item of data.channel_distribution) add(l.channelDist,item.channel,item.count,pct(item.percent,locale));
    for (const item of data.source_distribution) add(locale === 'pt-BR' ? 'Distribuição por origem' : 'Source distribution',item.source,item.count,pct(item.percent,locale));
    for (const item of data.category_distribution) add(locale === 'pt-BR' ? 'Distribuição por categoria' : 'Category distribution',item.category,item.count,pct(item.percent,locale));
    for (const item of data.topic_distribution) add(locale === 'pt-BR' ? 'Tópicos recorrentes' : 'Recurring topics',item.topic,item.count,pct(item.percent,locale));
    add(locale === 'pt-BR' ? 'Cobertura de dados' : 'Data coverage',locale === 'pt-BR' ? 'Feedbacks com avaliação' : 'Feedback with rating',data.data_coverage.rating_count,pct(data.kpis.total_feedback ? data.data_coverage.rating_count / data.kpis.total_feedback * 100 : null,locale));
    add(locale === 'pt-BR' ? 'Cobertura de dados' : 'Data coverage',locale === 'pt-BR' ? 'Análise estruturada disponível' : 'Structured analysis available',data.data_coverage.structured_analysis_count,pct(data.kpis.total_feedback ? data.data_coverage.structured_analysis_count / data.kpis.total_feedback * 100 : null,locale));
    for (const item of data.urgency_distribution) add(l.urgencyDist,item.level,item.count,pct(item.percent,locale));
    for (const item of data.trend) add(l.trend,item.date,item.total,'',`${l.positive}: ${item.positive}; ${l.neutral}: ${item.neutral}; ${l.negative}: ${item.negative}; ${locale === 'pt-BR' ? 'Misto' : 'Mixed'}: ${item.mixed}`);
  }

  return String.fromCharCode(0xfeff) + lines.join(String.fromCharCode(13,10));
}

function html(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch] ?? ch));
}
function table(headers: string[], rows: unknown[][], empty: string): string {
  if (!rows.length) return `<p class="empty">${html(empty)}</p>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map(x=>`<th>${html(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${html(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

export function buildReportsPrintHtml(data: ReportsData, filename: string, locale: Locale = 'pt-BR'): string {
  const l=copy[locale];
  const filters=[[l.source,data.filters.source??l.none],[l.channel,data.filters.channel??l.none],[l.sentiment,data.filters.sentiment??l.none],[l.category,data.filters.category??l.none]];
  const sentiment=(['positive','neutral','negative','mixed'] as const).map(k=>{const x=data.sentiment_distribution[k];return [k==='positive'?l.positive:k==='neutral'?l.neutral:k==='negative'?l.negative:(locale === 'pt-BR' ? 'Misto' : 'Mixed'),x?.count??0,pct(x?.percent??null,locale)];});
  const metrics=[[l.total,data.kpis.total_feedback],[l.high,data.kpis.high_urgency_count],[l.critical,data.kpis.critical_count],[locale === 'pt-BR' ? 'Feedbacks acompanhados no Inbox' : 'Inbox tracked feedback',data.inbox_resolution.tracked_feedback_count],[locale === 'pt-BR' ? 'Feedbacks resolvidos no Inbox' : 'Inbox resolved feedback',data.inbox_resolution.resolved_feedback_count],[locale === 'pt-BR' ? 'Taxa de resolução entre acompanhados' : 'Resolution rate among tracked',pct(data.inbox_resolution.resolution_rate_tracked_percent,locale)],[locale === 'pt-BR' ? 'Mediana de resolução (horas)' : 'Median resolution (hours)',data.inbox_resolution.median_resolution_hours ?? l.unavailable],[locale === 'pt-BR' ? 'Tickets totais' : 'Total tickets',data.tickets.total],[locale === 'pt-BR' ? 'Tickets abertos' : 'Open tickets',data.tickets.open],[locale === 'pt-BR' ? 'Tickets em andamento' : 'Tickets in progress',data.tickets.in_progress],[locale === 'pt-BR' ? 'Tickets aguardando' : 'Tickets waiting',data.tickets.waiting],[locale === 'pt-BR' ? 'Tickets resolvidos' : 'Tickets resolved',data.tickets.resolved],[locale === 'pt-BR' ? 'Tickets encerrados' : 'Tickets closed',data.tickets.closed]];
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${html(l.title)}</title><style>
  *{box-sizing:border-box}html{background:#f3f6f6}body{font:14px/1.55 Arial,sans-serif;color:#182326;margin:20px auto;padding:24px;width:calc(100% - 32px);max-width:900px;background:#fff;box-shadow:0 8px 32px rgba(20,40,40,.08);overflow-wrap:anywhere}header{border-bottom:3px solid #8de7d2;padding-bottom:14px;margin-bottom:22px}h1{font-size:clamp(22px,4vw,30px);margin:0 0 6px}h2{font-size:18px;margin:24px 0 8px;color:#183b39;break-after:avoid}.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:8px 18px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.card{border:1px solid #d8e1e0;border-radius:8px;padding:12px;min-width:0}.card strong{display:block;font-size:20px;margin-top:4px}.table-wrap{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}table{width:100%;border-collapse:collapse;margin:8px 0 16px;table-layout:auto}tr{break-inside:avoid}th,td{text-align:left;padding:8px;border-bottom:1px solid #e3e9e8;overflow-wrap:anywhere}th{background:#eff5f4;color:#294341}.empty{padding:14px;border:1px solid #d8e1e0;border-radius:8px}footer{margin-top:28px;border-top:1px solid #d8e1e0;padding-top:8px;color:#718082;font-size:11px}@media(max-width:600px){body{width:100%;margin:0;padding:18px 14px;box-shadow:none;font-size:13px}h2{font-size:16px}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.card{padding:10px}.card strong{font-size:18px}th,td{padding:7px 6px;font-size:12px}}@page{size:A4;margin:14mm}@media print{html{background:#fff}body{width:auto;max-width:none;margin:0;padding:0;box-shadow:none;font-size:10pt}h1{font-size:22pt}h2{font-size:14pt}.cards{grid-template-columns:repeat(3,1fr)}.table-wrap{overflow:visible}table{font-size:9pt}th,td{padding:6px;overflow-wrap:break-word}.card,table tr{break-inside:avoid}}
  </style></head><body><header><h1>${html(l.title)}</h1><p>${html(l.period)}: ${html(data.period.from)} — ${html(data.period.to)}</p></header>
  <section class="meta"><div><b>${html(l.timezone)}:</b> ${html(data.period.timezone)}</div><div><b>${html(l.filters)}:</b> ${html(filters.map(([k,v])=>k+': '+v).join(' · '))}</div></section>
  <h2>${html(l.metrics)}</h2><div class="cards">${metrics.map(([k,v])=>`<div class="card">${html(k)}<strong>${html(v)}</strong></div>`).join('')}</div>
  <p>${html(l.nps)}: ${html(l.unavailable)} · ${html(l.resolution)}: ${html(data.inbox_resolution.resolution_rate_tracked_percent === null ? l.unavailable : pct(data.inbox_resolution.resolution_rate_tracked_percent,locale))}</p>
  <h2>${html(l.sentimentDist)}</h2>${table([l.sentiment,l.count,l.percent],sentiment,l.noData)}
  <h2>${html(l.channelDist)}</h2>${table([l.channel,l.count,l.percent],data.channel_distribution.map(x=>[x.channel,x.count,pct(x.percent,locale)]),l.noData)}
  <h2>${html(locale === 'pt-BR' ? 'Distribuição por origem' : 'Source distribution')}</h2>${table([l.source,l.count,l.percent],data.source_distribution.map(x=>[x.source,x.count,pct(x.percent,locale)]),l.noData)}
  <h2>${html(locale === 'pt-BR' ? 'Distribuição por categoria' : 'Category distribution')}</h2>${table([l.category,l.count,l.percent],data.category_distribution.map(x=>[x.category,x.count,pct(x.percent,locale)]),l.noData)}
  <h2>${html(locale === 'pt-BR' ? 'Tópicos recorrentes' : 'Recurring topics')}</h2>${table([locale === 'pt-BR' ? 'Tópico' : 'Topic',l.count,l.percent],data.topic_distribution.map(x=>[x.topic,x.count,pct(x.percent,locale)]),l.noData)}
  <h2>${html(l.urgencyDist)}</h2>${table([l.urgencyDist,l.count,l.percent],data.urgency_distribution.map(x=>[x.level,x.count,pct(x.percent,locale)]),l.noData)}
  <h2>${html(l.trend)}</h2>${table([l.date,l.total,l.positive,l.neutral,l.negative,locale === 'pt-BR' ? 'Misto' : 'Mixed'],data.trend.map(x=>[x.date,x.total,x.positive,x.neutral,x.negative,x.mixed]),l.noData)}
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
