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
    const size = view.getUint32(offset + 18, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    files.set(name, decoder.decode(bytes.subarray(start, start + size)));
    offset = start + size;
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
    const files = unzipStored(bytes);
    assert.ok(files.has('[Content_Types].xml'));
    assert.ok(files.has('ppt/presentation.xml'));
    assert.ok(files.has('ppt/slides/slide1.xml'));
    assert.ok(files.has('ppt/slides/slide2.xml'));
    assert.ok(files.has('ppt/slides/slide3.xml'));
    assert.match(files.get('ppt/slides/slide1.xml') ?? '', /Apresentação de feedbacks/);
    assert.match(files.get('ppt/slides/slide2.xml') ?? '', /Principais descobertas/);
    assert.match(files.get('ppt/slides/slide3.xml') ?? '', /Recomendações/);
    assert.match(files.get('ppt/slides/slide4.xml') ?? '', /Dados de referência/);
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
});
