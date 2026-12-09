import { inflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ArtifactDocument } from '../../server/lib/ai-artifact-renderers.ts';
import { renderPptx } from '../../server/lib/ai-pptx-renderer.ts';

function unzipStored(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const uncompressedSize = view.getUint32(offset + 22, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const payload = bytes.subarray(start, start + compressedSize);
    const data = method === 8 ? inflateRawSync(payload) : method === 0 ? payload : null;
    assert.ok(data, `Unsupported ZIP compression method ${method}`);
    assert.equal(data.byteLength, uncompressedSize);
    files.set(name, decoder.decode(data));
    offset = start + compressedSize;
  }
  return files;
}

describe('PowerPoint artifact renderer', () => {
  const document: ArtifactDocument = {
    title: 'Apresentação de feedbacks',
    summary: 'Visão executiva dos feedbacks recebidos.',
    narrative: '# Principais descobertas\n- Clientes elogiam a facilidade de uso.\n- Há pedidos por melhorias no suporte.\n\n# Recomendações\n- Priorizar o tempo de resposta.\n- Acompanhar a satisfação.',
    columns: [{ key: 'topic', label: 'Tema' }, { key: 'count', label: 'Quantidade' }],
    rows: [{ topic: 'Suporte', count: 12 }, { topic: 'Usabilidade', count: 8 }],
    generatedAt: '2026-12-08T12:00:00.000Z',
  };

  it('creates a readable OOXML PowerPoint package with editable slides', () => {
    const bytes = renderPptx(document);
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    assert.equal(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(8, true), 8, 'PPTX entries must use DEFLATE compression (ZIP method 8)');
    const zipView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assert.equal(zipView.getUint16(12, true), 0x0021, 'PPTX local ZIP entries must use a valid DOS date (1980-01-01), not month/day zero');
    const centralDirectoryOffset = zipView.getUint32(bytes.length - 22 + 16, true);
    assert.equal(zipView.getUint16(centralDirectoryOffset + 14, true), 0x0021, 'PPTX central directory entries must use the same valid DOS date');
    const files = unzipStored(bytes);
    assert.ok(files.has('[Content_Types].xml'));
    assert.ok(files.has('ppt/presentation.xml'));
    const slides = [...files.entries()].filter(([name]) => name.startsWith('ppt/slides/slide') && name.endsWith('.xml')).map(([, xml]) => xml).join(' ');
    assert.doesNotMatch(slides, /<a:t(?:\s[^>]*)?>\s*<\/a:t>/);
    const master = files.get('ppt/slideMasters/slideMaster1.xml') ?? '';
    assert.match(master, /<p:clrMap[^>]+accent1="accent1"[^>]+bg1="lt1"[^>]+tx1="dk1"/);
    assert.doesNotMatch(master, /<p:clrMap[^>]+accent1="[0-9A-F]{6}"/);
    assert.ok(files.has('ppt/slides/slide1.xml'));
    assert.ok(files.has('ppt/slides/slide2.xml'));
    assert.ok(files.has('ppt/slides/slide3.xml'));
    assert.match(files.get('ppt/slides/slide1.xml') ?? '', /Apresentação de feedbacks/);
    assert.match(files.get('ppt/slides/slide2.xml') ?? '', /Principais descobertas/);
    assert.match(files.get('ppt/slides/slide3.xml') ?? '', /Recomendações/);
    assert.match(slides, /Visualização dos dados solicitados/);
    assert.match(slides, /Dados de referência/);
  });

  it('escapes untrusted text before writing it into slide XML', () => {
    const bytes = renderPptx({ ...document, title: 'A & B <C>' });
    const files = unzipStored(bytes);
    assert.match(files.get('ppt/slides/slide1.xml') ?? '', /A &amp; B &lt;C&gt;/);
  });

  it('rejects oversized data sets instead of silently truncating them', () => {
    assert.throws(() => renderPptx({ ...document, columns: Array.from({ length: 13 }, (_, i) => ({ key: 'c' + i, label: 'Column ' + i })) }), /12 columns/);
    assert.throws(() => renderPptx({ ...document, rows: Array.from({ length: 201 }, () => ({ topic: 'x', count: 1 })) }), /200 rows/);
  });

  it('renders Reports snapshots as executive analytics, not conversational slides', () => {
    const bytes = renderPptx({
      title: 'Relatório executivo ClarithmIA',
      sourceModule: 'reports',
      summary: 'Relatório de 2026-12-01 — 2026-12-08 · 8 feedbacks',
      columns: [
        { key: 'section', label: 'Seção' }, { key: 'indicator', label: 'Indicador' },
        { key: 'count', label: 'Quantidade' }, { key: 'percent', label: 'Percentual' },
        { key: 'details', label: 'Detalhes' },
      ],
      rows: [
        { section: 'Período', indicator: 'Intervalo', details: '2026-12-01 — 2026-12-08' },
        { section: 'Indicadores', indicator: 'Total de feedbacks', count: 8 },
        { section: 'Indicadores', indicator: 'Alta urgência', count: 2 },
        { section: 'Indicadores', indicator: 'Críticos', count: 1 },
        { section: 'Sentimento', indicator: 'Positivo', count: 3, percent: '37,5%' },
        { section: 'Sentimento', indicator: 'Negativo', count: 2, percent: '25%' },
        { section: 'Canais', indicator: 'YouTube', count: 8, percent: '100%' },
        { section: 'Origens', indicator: 'YouTube', count: 7, percent: '87,5%' },
        { section: 'Categorias', indicator: 'Bug', count: 5, percent: '62,5%' },
        { section: 'Tópicos', indicator: 'Login', count: 4, percent: '50%' },
        { section: 'Urgência', indicator: 'low', count: 7, percent: '87,5%' },
        { section: 'Tendência diária', indicator: '2026-12-08', count: 8, details: 'Positivo: 3; Neutro: 3; Negativo: 2' },
      ],
    });
    const files = unzipStored(bytes);
    const slides = [...files.entries()].filter(([name]) => name.startsWith('ppt/slides/slide') && name.endsWith('.xml')).map(([, xml]) => xml).join(' ');
    assert.match(slides, /Resumo executivo/);
    assert.match(slides, /Distribuição de sentimento/);
    assert.match(slides, /Distribuição por canal/);
    assert.match(slides, /Distribuição por origem/);
    assert.match(slides, /Distribuição por categoria/);
    assert.match(slides, /Tópicos recorrentes/);
    assert.match(slides, /Distribuição de urgência/);
    assert.match(slides, /Visualização: Distribuição de sentimento/);
    assert.match(slides, /Evolução no período/);
    assert.match(slides, /Metodologia e limites/);
    assert.doesNotMatch(slides, /Dados de referência/);
  });
});
