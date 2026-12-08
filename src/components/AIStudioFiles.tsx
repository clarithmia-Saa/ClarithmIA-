import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Clock3, Download, FileText, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import type { Translation } from '@/i18n';
import { getAuthToken } from '@/lib/supabase';

type ArtifactItem = {
  id: string;
  title: string;
  summary: string | null;
  format: string;
  file_size_bytes: number;
  source_module?: string;
  created_at: string;
  archived_at?: string | null;
};

type Props = { t: Translation; organizationId: string | null };

function formatBytes(bytes: number, locale: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'byte', unitDisplay: 'narrow', maximumFractionDigits: 1 }).format(bytes);
}

function AIStudioFiles({ t, organizationId }: Props) {
  const pt = t.language === 'PT';
  const locale = pt ? 'pt-BR' : 'en-US';
  const [activeItems, setActiveItems] = useState<ArtifactItem[]>([]);
  const [archivedItems, setArchivedItems] = useState<ArtifactItem[]>([]);
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [format, setFormat] = useState('all');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadFiles = useCallback(async () => {
    if (!organizationId) {
      setError(pt ? 'Não foi possível identificar o workspace atual.' : 'The active workspace could not be identified.');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('AUTH_REQUIRED');
      const headers = { authorization: 'Bearer ' + token, 'x-organization-id': organizationId };
      const [activeResponse, archivedResponse] = await Promise.all([
        fetch('/api/ai/artifacts?limit=100', { headers, cache: 'no-store' }),
        fetch('/api/ai/artifacts?archived=true&limit=100', { headers, cache: 'no-store' }),
      ]);
      const [activePayload, archivedPayload] = await Promise.all([
        activeResponse.json() as Promise<{ artifacts?: ArtifactItem[]; error?: { message?: string } }>,
        archivedResponse.json() as Promise<{ artifacts?: ArtifactItem[]; error?: { message?: string } }>,
      ]);
      if (!activeResponse.ok) throw new Error(activePayload.error?.message || 'ARTIFACT_LIBRARY_FAILED');
      if (!archivedResponse.ok) throw new Error(archivedPayload.error?.message || 'ARTIFACT_ARCHIVE_LIBRARY_FAILED');
      setActiveItems(Array.isArray(activePayload.artifacts) ? activePayload.artifacts : []);
      setArchivedItems(Array.isArray(archivedPayload.artifacts) ? archivedPayload.artifacts : []);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ARTIFACT_LIBRARY_FAILED');
    } finally {
      setLoading(false);
    }
  }, [organizationId, pt]);

  useEffect(() => { void loadFiles(); }, [loadFiles]);

  const formats = useMemo(() => Array.from(new Set(activeItems.map((item) => item.format.toLowerCase()))).sort(), [activeItems]);
  const currentItems = view === 'archived' ? archivedItems : activeItems;
  const visibleItems = useMemo(() => currentItems
    .filter((item) => view === 'archived' || format === 'all' || item.format.toLowerCase() === format)
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
  [currentItems, format, view]);

  async function download(item: ArtifactItem) {
    setBusyId(item.id);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('AUTH_REQUIRED');
      const response = await fetch('/api/ai/artifacts?id=' + encodeURIComponent(item.id), {
        headers: { authorization: 'Bearer ' + token, 'x-organization-id': organizationId ?? '' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('ARTIFACT_DOWNLOAD_FAILED');
      const objectUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = item.title + '.' + item.format;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ARTIFACT_DOWNLOAD_FAILED');
    } finally {
      setBusyId(null);
    }
  }

  async function mutate(item: ArtifactItem, action: 'archive' | 'restore' | 'delete') {
    if (action === 'delete' && !window.confirm(pt
      ? `Excluir definitivamente "${item.title}"? O arquivo não poderá ser recuperado.`
      : `Permanently delete "${item.title}"? This cannot be undone.`)) return;
    setBusyId(item.id);
    try {
      const token = await getAuthToken();
      if (!token) throw new Error('AUTH_REQUIRED');
      const response = await fetch('/api/ai/artifacts?id=' + encodeURIComponent(item.id), {
        method: action === 'delete' ? 'DELETE' : 'PATCH',
        headers: {
          authorization: 'Bearer ' + token,
          'x-organization-id': organizationId ?? '',
          ...(action === 'delete' ? {} : { 'content-type': 'application/json' }),
        },
        ...(action === 'delete' ? {} : { body: JSON.stringify({ action }) }),
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(action === 'archive' ? 'ARTIFACT_ARCHIVE_FAILED' : action === 'restore' ? 'ARTIFACT_RESTORE_FAILED' : 'ARTIFACT_DELETE_FAILED');
      await loadFiles();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ARTIFACT_OPERATION_FAILED');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="ai-studio-files">
      <header className="ai-studio-files-header">
        <div>
          <p className="panel-kicker"><FileText size={13} /> AI STUDIO</p>
          <h1>{pt ? 'Arquivos gerados' : 'Generated files'}</h1>
          <p>{pt ? 'Todos os materiais produzidos pelo Chat IA e pelas exportações do Reports ficam organizados aqui.' : 'Materials produced by Chat AI and Reports exports are organized here.'}</p>
        </div>
        <button type="button" className="ai-studio-refresh" onClick={() => void loadFiles()} disabled={loading} aria-busy={loading}>
          <RefreshCw size={15} /> {loading ? (pt ? 'Sincronizando…' : 'Syncing…') : (pt ? 'Atualizar' : 'Refresh')}
        </button>
      </header>

      <section className="panel ai-studio-library">
        <div className="ai-studio-tabs" role="tablist" aria-label={pt ? 'Estado dos arquivos' : 'File status'}>
          <button type="button" role="tab" aria-selected={view === 'active'} className={view === 'active' ? 'active' : ''} onClick={() => { setView('active'); setFormat('all'); }}>
            {pt ? 'Recentes' : 'Recent'} <span>{activeItems.length}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === 'archived'} className={view === 'archived' ? 'active' : ''} onClick={() => { setView('archived'); setFormat('all'); }}>
            {pt ? 'Arquivados' : 'Archived'} <span>{archivedItems.length}</span>
          </button>
          {view === 'active' && <label className="ai-studio-format-filter"><span>{pt ? 'Formato' : 'Format'}</span><select value={format} onChange={(event) => setFormat(event.target.value)}><option value="all">{pt ? 'Todos' : 'All'}</option>{formats.map((item) => <option value={item} key={item}>{item.toUpperCase()}</option>)}</select></label>}
        </div>

        {error && <div className="ai-studio-error" role="alert">{pt ? 'Não foi possível concluir a operação: ' : 'The operation could not be completed: '}{error}<button type="button" onClick={() => void loadFiles()}>{pt ? 'Tentar novamente' : 'Try again'}</button></div>}
        {loading ? <div className="ai-studio-empty" role="status">{pt ? 'Carregando arquivos…' : 'Loading files…'}</div> : visibleItems.length ? (
          <div className="ai-studio-file-list">
            {visibleItems.map((item) => (
              <article className="ai-studio-file" key={item.id}>
                <div className="ai-studio-file-format">{item.format.toUpperCase()}</div>
                <div className="ai-studio-file-meta">
                  <strong>{item.title}</strong>
                  <span>{item.summary || (pt ? 'Arquivo gerado pela ClarithmIA' : 'File generated by ClarithmIA')}</span>
                  <small>{item.source_module === 'reports' ? (pt ? 'Origem: Reports' : 'Source: Reports') : (pt ? 'Origem: Chat IA' : 'Source: Chat AI')} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(item.created_at))} · {formatBytes(item.file_size_bytes, locale)}</small>
                  {view === 'archived' && item.archived_at && <small className="ai-studio-archived-date"><Clock3 size={12} /> {pt ? 'Arquivado em ' : 'Archived on '}{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(item.archived_at))}</small>}
                </div>
                <div className="ai-studio-file-actions">
                  <button type="button" onClick={() => void download(item)} disabled={busyId === item.id} aria-label={pt ? 'Baixar arquivo' : 'Download file'} title={pt ? 'Baixar' : 'Download'}><Download size={17} /></button>
                  {view === 'active'
                    ? <button type="button" className="archive" onClick={() => void mutate(item, 'archive')} disabled={busyId === item.id} aria-label={pt ? 'Arquivar' : 'Archive'} title={pt ? 'Arquivar' : 'Archive'}><Archive size={17} /></button>
                    : <button type="button" className="restore" onClick={() => void mutate(item, 'restore')} disabled={busyId === item.id} aria-label={pt ? 'Restaurar' : 'Restore'} title={pt ? 'Restaurar' : 'Restore'}><RotateCcw size={17} /></button>}
                  <button type="button" className="delete" onClick={() => void mutate(item, 'delete')} disabled={busyId === item.id} aria-label={pt ? 'Excluir definitivamente' : 'Delete permanently'} title={pt ? 'Excluir definitivamente' : 'Delete permanently'}><Trash2 size={17} /></button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="ai-studio-empty">{view === 'archived'
            ? (pt ? 'Nenhum arquivo arquivado. Arquive materiais para organizá-los aqui.' : 'No archived files. Archive materials to organize them here.')
            : activeItems.length ? (pt ? 'Nenhum arquivo neste formato.' : 'No files in this format.')
              : (pt ? 'Nenhum arquivo gerado ainda. Use o botão + no Chat IA ou exporte um relatório.' : 'No generated files yet. Use the + button in Chat AI or export a report.')}</div>
        )}
      </section>
      <p className="ai-studio-files-note">{pt ? 'Os arquivos permanecem privados e são exibidos conforme as permissões do workspace. A listagem atual mostra até 100 arquivos por estado.' : 'Files remain private and are shown according to workspace permissions. The current list displays up to 100 files per status.'}</p>
    </div>
  );
}

export default AIStudioFiles;
