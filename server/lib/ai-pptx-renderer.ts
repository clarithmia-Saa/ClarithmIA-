import { deflateRawSync } from 'node:zlib';
import type { ArtifactDocument } from './ai-artifact-renderers.ts';

export function renderPptx(document: ArtifactDocument): Uint8Array {
  if (!document || !Array.isArray(document.columns) || !Array.isArray(document.rows)) throw new TypeError('A structured presentation document is required.');
  if (document.columns.length > 12 || document.rows.length > 200) throw new RangeError('PowerPoint supports up to 12 columns and 200 rows.');
  const encoder = new TextEncoder();
  const esc = (value: unknown) => Array.from(String(value ?? '')).filter((char) => { const code = char.charCodeAt(0); return code === 9 || code === 10 || code === 13 || code >= 32; }).join('').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] ?? c));
  const crc32 = (bytes: Uint8Array) => { let crc = 0xffffffff; for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; };
  const zip = (files: Array<{name:string; content:string}>) => {
    const local: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
    for (const file of files) {
      const name = encoder.encode(file.name), data = encoder.encode(file.content);
      // OPC/OOXML packages must use raw DEFLATE (ZIP method 8), not Stored (method 0).
      const compressed = new Uint8Array(deflateRawSync(data));
      const crc = crc32(data);
      const h = new Uint8Array(30 + name.length), v = new DataView(h.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
      // ZIP DOS timestamps must contain a valid calendar date; zero encodes month/day 0,
      // which tolerant desktop readers accept but stricter Office mobile readers may reject.
      v.setUint16(10, 0, true); v.setUint16(12, 0x0021, true); // 1980-01-01 00:00:00 (deterministic)
      v.setUint16(8, 8, true); v.setUint32(14, crc, true);
      v.setUint32(18, compressed.length, true); v.setUint32(22, data.length, true);
      v.setUint16(26, name.length, true); h.set(name, 30); local.push(h, compressed);
      const d = new Uint8Array(46 + name.length), q = new DataView(d.buffer);
      q.setUint32(0, 0x02014b50, true); q.setUint16(4, 20, true); q.setUint16(6, 20, true);
      q.setUint16(8, 0x0800, true); q.setUint16(10, 8, true); q.setUint16(12, 0, true); q.setUint16(14, 0x0021, true);
      q.setUint32(16, crc, true);
      q.setUint32(20, compressed.length, true); q.setUint32(24, data.length, true);
      q.setUint16(28, name.length, true); q.setUint32(42, offset, true); d.set(name, 46);
      central.push(d); offset += h.length + compressed.length;
    }
    const csize = central.reduce((n, x) => n + x.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, csize, true); ev.setUint32(16, offset, true);
    const parts = [...local, ...central, end], out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let p = 0; for (const part of parts) { out.set(part, p); p += part.length; } return out;
  };
  const A='http://schemas.openxmlformats.org/drawingml/2006/main', P='http://schemas.openxmlformats.org/presentationml/2006/main', R='http://schemas.openxmlformats.org/officeDocument/2006/relationships', W=12192000,H=6858000;
  const para=(text:string,size=1800,color='263D4A',bold=false,bullet=false)=>'<a:p>'+(bullet?'<a:pPr marL="285750" indent="-190500"><a:buChar char="•"/></a:pPr>':'<a:pPr/>')+'<a:r><a:rPr lang="pt-BR" sz="'+size+'" b="'+(bold?1:0)+'"><a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill><a:latin typeface="Aptos"/></a:rPr><a:t xml:space="preserve">'+esc(text)+'</a:t></a:r><a:endParaRPr lang="pt-BR" sz="'+size+'"/></a:p>';
  const box=(id:number,name:string,x:number,y:number,w:number,h:number,body:string,fill?:string)=>'<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="'+name+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'+(fill?'<a:solidFill><a:srgbClr val="'+fill+'"/></a:solidFill>':'<a:noFill/>')+'<a:ln><a:noFill/></a:ln></p:spPr>'+(body?'<p:txBody><a:bodyPr wrap="square" anchor="t" lIns="150000" rIns="120000" tIns="90000"/><a:lstStyle/>'+body+'</p:txBody>':'')+'</p:sp>';
  const slide=(title:string,items:string[],cover=false)=>{const bg=cover?'102A3A':'F7F9FA',accent='147D83';let s=box(2,'Background',0,0,W,H,'',bg);if(cover){s+=box(3,'Brand',750000,1050000,10500000,500000,para('CLARITHMIA  /  INSIGHTS',1400,'77D4D0',true));s+=box(4,'Title',750000,1950000,10500000,2000000,para(title,3400,'FFFFFF',true));s+=box(5,'Subtitle',800000,4300000,10000000,900000,para(items[0]||'Inteligência de feedback para decisões melhores',1900,'D9E5E9'));}else{s+=box(3,'Accent',0,0,W,100000,'',accent);s+=box(4,'Section',650000,420000,10500000,300000,para('CLARITHMIA  /  APRESENTAÇÃO',1000,accent,true));s+=box(5,'Title',650000,850000,10800000,850000,para(title,2700,'173342',true));s+=box(6,'Content',700000,1850000,10600000,4200000,items.slice(0,8).map(x=>para(x,1650,'344955',false,true)).join(''));s+=box(7,'Footer',650000,6380000,10500000,250000,para('Material baseado nas evidências disponíveis',900,'71828B'));}return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'+s+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';};
  const visualSlide = (title: string, entries: Array<{ label: string; value: number; percent?: number }>) => {
    const usable = entries.filter(item => Number.isFinite(item.value) && item.value > 0).slice(0, 8);
    if (!usable.length) return '';
    const maximum = Math.max(1, ...usable.map(item => item.value));
    const distributionTotal = usable.reduce((sum, item) => sum + item.value, 0);
    let xml = box(2, 'Background', 0, 0, W, H, '', 'F7F9FA');
    xml += box(3, 'Accent', 0, 0, W, 100000, '', '147D83');
    xml += box(4, 'Brand', 650000, 300000, 10500000, 260000, para('CLARITHMIA  /  INSIGHTS EXECUTIVOS', 1000, '147D83', true));
    xml += box(5, 'Title', 650000, 700000, 10800000, 650000, para(title, 2600, '173342', true));
    if (/sentimento|sentiment/i.test(title)) {
      const colors = ['25A879','D45B58','89979E','E5A044','147D83','716DAE'];
      const cx=3500000, cy=3900000, radius=1450000, ring=310000, segments=144;
      for(let step=0;step<segments;step++){
        const theta=-Math.PI/2+(step+0.5)*Math.PI*2/segments;
        const ratio=(step+0.5)/segments; let acc=0, chosen=0;
        for(let j=0;j<usable.length;j++){const item=usable[j];if(!item)continue;acc+=item.value/distributionTotal;if(ratio<=acc){chosen=j;break;}}
        const w=Math.round(radius*Math.PI*2/segments*1.12), h=ring;
        const x=cx+Math.cos(theta)*radius, y=cy+Math.sin(theta)*radius;
        xml+='<p:sp><p:nvSpPr><p:cNvPr id="'+(20+step)+'" name="Donut segment '+step+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm rot="'+Math.round((theta+Math.PI/2)*180/Math.PI*60000)+'"><a:off x="'+Math.round(x-w/2)+'" y="'+Math.round(y-h/2)+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="'+(colors[chosen] ?? '147D83')+'"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>';
      }
      xml+=box(180,'Donut center',cx-radius+ring,cy-radius+ring,(radius-ring)*2,(radius-ring)*2,'','FFFFFF');
      xml+=box(181,'Donut total',cx-radius+ring+100000,cy-110000,(radius-ring)*2-200000,380000,para(distributionTotal.toLocaleString('pt-BR'),2700,'173342',true));
      xml+=box(182,'Donut caption',cx-radius+ring+100000,cy+230000,(radius-ring)*2-200000,250000,para('FEEDBACKS',1050,'71828B',true));
      usable.forEach((item,index)=>{
        const y=1850000+index*570000, pct=item.percent!==undefined&&Number.isFinite(item.percent)?item.percent:item.value/distributionTotal*100;
        xml+=box(190+index*3,'Legend swatch '+index,7600000,y,180000,180000,'',colors[index]??'147D83');
        xml+=box(191+index*3,'Legend label '+index,7900000,y-50000,3000000,220000,para(item.label.slice(0,36),1350,'344955',true));
        xml+=box(192+index*3,'Legend value '+index,7900000,y+180000,3000000,200000,para(item.value.toLocaleString('pt-BR')+' · '+pct.toFixed(1).replace('.',',')+'%',1150,'52636B'));
      });
    } else {
      usable.forEach((item,index)=>{
        const y=1550000+index*570000, semantic=/positiv|positive/i.test(item.label)?'25A879':/negativ|negative|cr[ií]tic/i.test(item.label)?'D45B58':/neutr/i.test(item.label)?'89979E':/urg[eê]ncia|urgent|alta|high/i.test(title+' '+item.label)?'E5A044':'147D83';
        const width=Math.max(10000,Math.round(5200000*item.value/maximum));
        const pct=item.percent!==undefined&&Number.isFinite(item.percent)?Math.max(0,Math.min(100,item.percent)):(distributionTotal>0?item.value/distributionTotal*100:0);
        xml+=box(10+index*4,'Label '+index,700000,y,3000000,260000,para(item.label.slice(0,52),1450,'344955',true));
        xml+=box(11+index*4,'Track '+index,3900000,y+25000,5200000,170000,'','E4EAEC');
        xml+=box(12+index*4,'Bar '+index,3900000,y+25000,width,170000,'',semantic);
        xml+=box(13+index*4,'Value '+index,9350000,y-10000,1900000,260000,para(item.value.toLocaleString('pt-BR')+' · '+pct.toFixed(1).replace('.',',')+'%',1250,'52636B',true));
      });
    }
    xml+=box(50,'Footer',650000,6380000,10500000,250000,para('Visualização calculada somente a partir dos valores disponíveis no arquivo.',900,'71828B'));
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'+xml+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
  };
  const isReportsSnapshot = document.sourceModule === 'reports'
    && ['section','indicator','count','percent','details'].every(key => document.columns.some(column => column.key === key));
  let slides: string[];
  if (isReportsSnapshot) {
    const rows = document.rows.map(row => ({
      section: String(row.section ?? ''),
      indicator: String(row.indicator ?? ''),
      count: row.count == null || row.count === '' ? '' : String(row.count),
      percent: String(row.percent ?? ''),
      details: String(row.details ?? ''),
    }));
    const find = (section: RegExp, indicator: RegExp) => rows.find(row => section.test(row.section) && indicator.test(row.indicator));
    const total = find(/^(indicadores|metrics)$/i, /^(total de feedbacks|total feedback)$/i);
    const period = find(/^(período|period)$/i, /^(intervalo|range)$/i);
    const filters = rows.filter(row => /^(filtros|filters)$/i.test(row.section));
    const metrics = rows.filter(row => /^(indicadores|metrics)$/i.test(row.section));
    const distributions = [
      { title: 'Distribuição de sentimento', pattern: /^(sentimento|sentiment)$/i },
      { title: 'Distribuição por canal', pattern: /^(canais|channels)$/i },
      { title: 'Distribuição de urgência', pattern: /^(urgência|urgency)$/i },
      { title: 'Distribuição por origem', pattern: /^(origens|sources)$/i },
      { title: 'Distribuição por categoria', pattern: /^(categorias|categories)$/i },
      { title: 'Tópicos recorrentes', pattern: /^(tópicos|topics)$/i },
    ];
    const summary = document.summary || 'Apresentação executiva baseada no snapshot carregado do Reports.';
    slides = [slide((document.title || 'Relatório executivo ClarithmIA').slice(0,160), [
      summary,
      period?.details ? 'Período analisado: ' + period.details : 'Período conforme filtros do relatório',
      'Fonte: snapshot analítico do Reports',
    ], true)];
    slides.push(slide('Resumo executivo', [
      'Total de feedbacks: ' + (total?.count || 'Não disponível'),
      ...metrics.filter(row => !/total de feedbacks|total feedback/i.test(row.indicator)).map(row => row.indicator + ': ' + (row.count || 'Não disponível')),
      'Os indicadores refletem somente os dados agregados disponíveis no snapshot.',
    ]));
    if (filters.length) slides.push(slide('Escopo e filtros aplicados', filters.map(row => row.indicator + ': ' + (row.details || 'Todos'))));
    for (const group of distributions) {
      const items = rows.filter(row => group.pattern.test(row.section))
        .map(row => row.indicator + ': ' + (row.count || '0') + (row.percent ? ' (' + row.percent + ')' : ''));
      if (items.length) {
        slides.push(slide(group.title, items));
        const visualEntries = rows.filter(row => group.pattern.test(row.section)).map(row => {
          const parsed = Number(row.count);
          const percentMatch = /^(-?\\d+(?:[.,]\\d+)?)\\s*%$/.exec(row.percent.trim());
          return { label: row.indicator || 'Não classificado', value: Number.isFinite(parsed) ? parsed : 0,
            percent: percentMatch ? Number((percentMatch[1] ?? '0').replace(',', '.')) : undefined };
        });
        const visual = visualSlide('Visualização: ' + group.title, visualEntries);
        if (visual) slides.push(visual);
      }
    }
    const trendRows = rows.filter(row => /^(tendência diária|daily trend)$/i.test(row.section));
    const trendTotal = trendRows.reduce((sum, row) => sum + (Number(row.count) || 0), 0);
    const trendMatchesSnapshot = total?.count !== undefined && total?.count !== '' && Number.isFinite(Number(total.count))
      ? trendTotal === Number(total.count) : true;
    if (trendRows.length && trendMatchesSnapshot) {
      const selected = trendRows.length <= 8 ? trendRows : Array.from({ length: 8 }, (_, index) => trendRows[Math.round(index * (trendRows.length - 1) / 7)]).filter((row): row is (typeof trendRows)[number] => row !== undefined);
      slides.push(slide('Evolução no período', selected.map(row => row.indicator + ': ' + row.count + ' feedbacks' + (row.details ? ' — ' + row.details : ''))));
    }
    if (trendRows.length && !trendMatchesSnapshot) slides.push(slide('Limitação da série temporal', [
      'A soma da tendência diária não corresponde ao total de feedbacks do snapshot.',
      'A série foi omitida para evitar uma visualização quantitativa inconsistente.',
      'Recarregue o Reports após a correção da consulta de origem.'
    ]));
    slides.push(slide('Metodologia e limites', [
      'Apresentação produzida exclusivamente a partir do snapshot carregado no Reports.',
      'Os dados são agregados; feedbacks individuais não são incluídos.',
      'Indicadores sem escala ou ciclo de medição verificado permanecem indisponíveis.',
      'Não há nova consulta nem reprocessamento de análise durante a exportação.',
    ]));
  } else {
    const narrative=(document.narrative||document.summary||'').replace(/\r/g,'').split('\n');const sections:Array<{title:string;items:string[]}>=[];let section={title:'Visão geral',items:[] as string[]};const flush=()=>{if(section.items.length)sections.push(section);};for(const raw of narrative){const line=raw.trim();if(!line)continue;const h=line.match(/^#{1,6}\s+(.+)$/);if(h){flush();section={title:(h[1] ?? 'Seção').replace(/[*_]/g,''),items:[]};}else{section.items.push(line.replace(/^[-*+]\s+/,'').replace(/^\d+[.)]\s+/,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(/[*_`]/g,'').slice(0,420));if(section.items.length===8){flush();section={title:'Continuação',items:[]};}}}flush();
    slides=[slide((document.title||'Apresentação ClarithmIA').slice(0,160),[document.summary||'Inteligência de feedback para decisões melhores'],true)];for(const part of sections){for(let i=0;i<part.items.length;i+=8)slides.push(slide(part.title,part.items.slice(i,i+8)));}
    const categoryColumn = document.columns.find(column => /sentiment|sentimento|categor|tema|topic|channel|canal|source|origem|status|prioridade/i.test(column.key + ' ' + column.label));
    const numericColumn = document.columns.find(column => /count|quantidade|total|volume|score|pontua|percent|valor|value/i.test(column.key + ' ' + column.label));
    if (categoryColumn && numericColumn && document.rows.length) {
      const grouped = new Map<string, number>();
      for (const row of document.rows) {
        const label = String(row?.[categoryColumn.key] ?? 'Não classificado').trim() || 'Não classificado';
        const value = Number(row?.[numericColumn.key]);
        if (Number.isFinite(value) && value >= 0) grouped.set(label, (grouped.get(label) ?? 0) + value);
      }
      const entries = [...grouped.entries()].sort((a,b) => b[1]-a[1]).slice(0,8).map(([label,value]) => ({label,value}));
      const visualTitle = /sentiment|sentimento/i.test(categoryColumn.key + ' ' + categoryColumn.label) ? 'Visualização: Distribuição de sentimento' : 'Visualização dos dados solicitados';
      const visual = visualSlide(visualTitle, entries);
      if (visual) slides.push(visual);
    }
    if(document.columns.length&&document.rows.length){const cols=document.columns.slice(0,4);slides.push(slide('Dados de referência',[cols.map(c=>c.label).join(' | '),...document.rows.slice(0,9).map(row=>cols.map(c=>String(row?.[c.key]??'').replace(/\s+/g,' ').slice(0,60)).join(' | '))]));}slides.push(slide('Escopo e limitações',['A apresentação reflete somente os dados e evidências fornecidos ao processo.','Interpretações não verificadas devem ser tratadas como hipóteses.','Gerado pelo AI Studio da ClarithmIA.']));

  }
  if(slides.length>30)throw new RangeError('PowerPoint exceeds the 30-slide safety limit.');
  const overrides=slides.map((_,i)=>'<Override PartName="/ppt/slides/slide'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>').join(''),ids=slides.map((_,i)=>'<p:sldId id="'+(256+i)+'" r:id="rId'+(i+2)+'"/>').join(''),rels='<Relationship Id="rId1" Type="'+R+'/slideMaster" Target="slideMasters/slideMaster1.xml"/>'+slides.map((_,i)=>'<Relationship Id="rId'+(i+2)+'" Type="'+R+'/slide" Target="slides/slide'+(i+1)+'.xml"/>').join('');
  const root='http://schemas.openxmlformats.org/package/2006/relationships';const files=[
    {name:'[Content_Types].xml',content:'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'+overrides+'</Types>'},
    {name:'_rels/.rels',content:'<?xml version="1.0"?><Relationships xmlns="'+root+'"><Relationship Id="rId1" Type="'+R+'/officeDocument" Target="ppt/presentation.xml"/></Relationships>'},
    {name:'ppt/presentation.xml',content:'<?xml version="1.0"?><p:presentation xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+ids+'</p:sldIdLst><p:sldSz cx="'+W+'" cy="'+H+'" type="wide"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'},
    {name:'ppt/_rels/presentation.xml.rels',content:'<?xml version="1.0"?><Relationships xmlns="'+root+'">'+rels+'</Relationships>'},
    {name:'ppt/slideMasters/slideMaster1.xml',content:'<?xml version="1.0"?><p:sldMaster xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" tx1="dk1" tx2="dk2" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr lang="pt-BR" sz="3000" b="1"><a:latin typeface="Aptos Display"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr lang="pt-BR" sz="1800"><a:latin typeface="Aptos"/></a:defRPr></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr lang="pt-BR" sz="1600"><a:latin typeface="Aptos"/></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>'},
    {name:'ppt/slideMasters/_rels/slideMaster1.xml.rels',content:'<?xml version="1.0"?><Relationships xmlns="'+root+'"><Relationship Id="rId1" Type="'+R+'/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="'+R+'/theme" Target="../theme/theme1.xml"/></Relationships>'},
    {name:'ppt/slideLayouts/slideLayout1.xml',content:'<?xml version="1.0"?><p:sldLayout xmlns:a="'+A+'" xmlns:r="'+R+'" xmlns:p="'+P+'" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'},
    {name:'ppt/slideLayouts/_rels/slideLayout1.xml.rels',content:'<?xml version="1.0"?><Relationships xmlns="'+root+'"><Relationship Id="rId1" Type="'+R+'/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>'},
    {name:'ppt/theme/theme1.xml',content:'<?xml version="1.0"?><a:theme xmlns:a="'+A+'" name="ClarithmIA"><a:themeElements><a:clrScheme name="ClarithmIA"><a:dk1><a:srgbClr val="173342"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="102A3A"/></a:dk2><a:lt2><a:srgbClr val="F7F9FA"/></a:lt2><a:accent1><a:srgbClr val="147D83"/></a:accent1><a:accent2><a:srgbClr val="77D4D0"/></a:accent2><a:accent3><a:srgbClr val="71828B"/></a:accent3><a:accent4><a:srgbClr val="D9E5E9"/></a:accent4><a:accent5><a:srgbClr val="344955"/></a:accent5><a:accent6><a:srgbClr val="A8C5C4"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Aptos"><a:majorFont><a:latin typeface="Aptos Display"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="ClarithmIA"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>'}
  ];slides.forEach((s,i)=>{files.push({name:'ppt/slides/slide'+(i+1)+'.xml',content:s});files.push({name:'ppt/slides/_rels/slide'+(i+1)+'.xml.rels',content:'<?xml version="1.0"?><Relationships xmlns="'+root+'"><Relationship Id="rId1" Type="'+R+'/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>'});});return zip(files);
}
