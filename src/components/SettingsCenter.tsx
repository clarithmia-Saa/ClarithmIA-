import { useEffect, useState, type ReactNode } from 'react';
import { getAuthToken, supabase } from '@/lib/supabase';
import { ArrowLeft, Check, ChevronRight, Copy, Eye, Globe2, KeyRound, LockKeyhole, LogOut, Shield, Trash2, Unplug, Users, Webhook, X } from 'lucide-react';
import type { Language } from '@/i18n';
import MetalSelect from '@/components/MetalSelect';

type Props = { language: Language; onLanguageChange: (language: Language) => void; email?: string; onSignOut: () => void; onOpenWorkspace: () => void };

type SavedSection = 'members' | 'integrations' | 'secrets' | 'sensitive' | null;
type ArchivedMember = { member_id: string; full_name: string | null; email: string; role: string; expires_at: string };
type IntegrationInventoryItem = { integration_id: string; display_name: string; provider: string; secret_types: string[]; status: string };

const savedCards = [
  { id: 'members' as const, title: 'Membros salvos', description: 'Contas preservadas fora do Workspace', icon: Users },
  { id: 'integrations' as const, title: 'Integrações salvas', description: 'Conexões vinculadas ao Workspace', icon: Unplug },
  { id: 'secrets' as const, title: 'Integrações com segredos', description: 'Webhooks, tokens e identificadores técnicos', icon: KeyRound },
  { id: 'sensitive' as const, title: 'Informações sensíveis', description: 'Dados pessoais e segurança da conta', icon: Shield },
];

function Notice({ children }: { children: ReactNode }) {
  return <div className="sc-notice"><LockKeyhole size={15} /> <span>{children}</span></div>;
}

export default function SettingsCenter({ language, onLanguageChange, email, onSignOut, onOpenWorkspace }: Props) {
  const [section, setSection] = useState<SavedSection>(null);
  const [tab, setTab] = useState<'account' | 'notifications' | 'privacy'>('account');
  const [showEmailCopied, setShowEmailCopied] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [toast, setToast] = useState('');
  const [notificationPrefs, setNotificationPrefs] = useState({ highPositive: true, highNegative: true, insights: true, integrations: true, workspace: true, product: false });
  const [sentimentFrequency, setSentimentFrequency] = useState<'weekly' | 'daily' | 'off'>('weekly');
  const [privacyPrefs, setPrivacyPrefs] = useState({ feedback: true, reports: true, insights: true, integrations: false });
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [archivedMembers, setArchivedMembers] = useState<ArchivedMember[]>([]);
  const [integrationInventory, setIntegrationInventory] = useState<IntegrationInventoryItem[]>([]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState(false);
  const [deletionPassword, setDeletionPassword] = useState('');
  const [deletionConfirmation, setDeletionConfirmation] = useState('');
  const [deletionWorkspaces, setDeletionWorkspaces] = useState<Array<{ id: string; name: string; role: string; lastAdmin: boolean }>>([]);
  const [selectedDeleteWorkspaces, setSelectedDeleteWorkspaces] = useState<string[]>([]);
  const [archiveError, setArchiveError] = useState(false);
  const [inventoryError, setInventoryError] = useState(false);
  const [privacyError, setPrivacyError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) { if (active) setPreferencesReady(true); return; }
      const { data: memberships } = await supabase.from('organization_members')
        .select('organization_id,role,organizations(name)')
        .eq('user_id', user.id).eq('role', 'admin');
      if (active && memberships?.length) {
        const rows = memberships as Array<{ organization_id: string; role: string; organizations: { name?: string } | null }>;
        const counts = await supabase.from('organization_members').select('organization_id').eq('role', 'admin')
          .in('organization_id', rows.map(row => row.organization_id));
        const adminCounts = new Map<string, number>();
        for (const row of counts.data || []) adminCounts.set(row.organization_id, (adminCounts.get(row.organization_id) || 0) + 1);
        if (active) setDeletionWorkspaces(rows.map(row => ({ id: row.organization_id, name: row.organizations?.name || 'Workspace', role: row.role, lastAdmin: (adminCounts.get(row.organization_id) || 0) <= 1 })));
      }
      const { data, error } = await supabase.from('user_preferences').select('language,notification_preferences,sentiment_frequency,privacy_preferences').eq('user_id', user.id).maybeSingle();
      if (!active) return;
      if (error) { console.error('[Settings] Could not load preferences', error.message); notify('Não foi possível carregar todas as preferências salvas.'); }
      if (data) {
        if (data.language === 'pt' || data.language === 'en') onLanguageChange(data.language);
        if (data.notification_preferences && typeof data.notification_preferences === 'object') setNotificationPrefs((p) => ({ ...p, ...data.notification_preferences }));
        if (data.sentiment_frequency === 'weekly' || data.sentiment_frequency === 'daily' || data.sentiment_frequency === 'off') setSentimentFrequency(data.sentiment_frequency);
        if (data.privacy_preferences && typeof data.privacy_preferences === 'object') setPrivacyPrefs((p) => ({ ...p, ...data.privacy_preferences }));
      }
      setPreferencesReady(true);
    })();
    return () => { active = false; };
  }, []);

  const persistPreferences = async (patch: Record<string, unknown>) => {
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) { notify('Entre novamente para salvar suas preferências.'); return false; }
    const { error } = await supabase.from('user_preferences').upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) { console.error('[Settings] Save failed', error.message); notify('Não foi possível salvar. Tente novamente.'); return false; }
    notify('Preferência salva'); return true;
  };

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2800); };
  const copyEmail = async () => {
    if (!email) return;
    try { await navigator.clipboard.writeText(email); setShowEmailCopied(true); notify('E-mail copiado'); window.setTimeout(() => setShowEmailCopied(false), 1800); }
    catch { notify('Não foi possível copiar neste navegador'); }
  };
  const toggleNotification = (key: keyof typeof notificationPrefs) => { const next = { ...notificationPrefs, [key]: !notificationPrefs[key] }; setNotificationPrefs(next); if (preferencesReady) void persistPreferences({ notification_preferences: next }); };
  const togglePrivacy = (key: keyof typeof privacyPrefs) => { const next = { ...privacyPrefs, [key]: !privacyPrefs[key] }; void updatePrivacy(next); };

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: memberships } = await supabase.from('organization_members').select('organization_id,role').eq('user_id', user.id);
      const membership = memberships?.[0];
      if (!membership || !active) return;
      setOrganizationId(membership.organization_id);
      const [privacy, archived, inventory, deletion] = await Promise.all([
        supabase.from('organization_settings').select('privacy_settings').eq('organization_id', membership.organization_id).maybeSingle(),
        membership.role === 'admin' ? supabase.rpc('list_archived_organization_members', { p_organization_id: membership.organization_id }) : Promise.resolve({data:[],error:null}),
        supabase.rpc('list_settings_integration_secret_metadata', { p_organization_id: membership.organization_id }),
        supabase.from('account_deletion_requests').select('status').eq('user_id', user.id).maybeSingle()
      ]);
      if (!active) return;
      const privacySettings = privacy.data?.privacy_settings;
      if (privacy.error) setPrivacyError(true);
      if (privacySettings) setPrivacyPrefs(p => ({...p,...privacySettings}));
      if (archived.error) setArchiveError(true);
      else if (archived.data) setArchivedMembers(archived.data);
      if (inventory.error) setInventoryError(true);
      else if (inventory.data) {
        const { data: statuses, error: statusError } = await supabase.from('organization_integrations').select('id,status').eq('organization_id', membership.organization_id);
        if (statusError) setInventoryError(true);
        else {
          const statusMap = new Map<string, string>((statuses || []).map((row) => [row.id, row.status] as const));
          setIntegrationInventory((inventory.data as IntegrationInventoryItem[]).map((item) => ({...item,status:statusMap.get(item.integration_id) || 'disconnected'})));
        }
      }
      if (deletion.data?.status === 'pending') setDeleteRequest(true);
    })();
    return () => { active = false; };
  }, []);

  const updatePrivacy = async (next: typeof privacyPrefs) => {
    if (!organizationId) { notify('Workspace não encontrado.'); return; }
    const { error } = await supabase.rpc('update_workspace_privacy', { p_organization_id: organizationId, p_privacy_settings: next });
    if (error) { notify(error.code === '42501' ? 'Somente administradores podem salvar esta preferência.' : 'Não foi possível salvar as preferências de privacidade.'); return; }
    setPrivacyPrefs(next); notify('Preferências do Workspace salvas');
  };
  const changePassword = async () => {
    if (newPassword.length < 12 || newPassword !== confirmPassword) { notify('Use pelo menos 12 caracteres e confirme a mesma senha.'); return; }
    setBusyAction(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    setBusyAction(false);
    if (error) { notify(error.message); return; }
    setNewPassword(''); setConfirmPassword(''); setShowPasswordPanel(false); notify('Senha atualizada com sucesso');
  };
  const submitDeletionRequest = async () => {
    if (!deletionPassword || deletionConfirmation !== 'EXCLUIR') {
      notify('Informe sua senha atual e digite EXCLUIR para confirmar.'); return;
    }
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user?.email) { notify('Sua sessão expirou. Entre novamente.'); return; }
    setBusyAction(true);
    try {
      if (!deleteRequest) {
        const { error } = await supabase.rpc('request_account_deletion');
        if (error) throw new Error('Não foi possível registrar a solicitação de exclusão.');
        setDeleteRequest(true);
      }
      const token = await getAuthToken();
      if (!token) throw new Error('Sua sessão expirou. Entre novamente para continuar.');
      const response = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ password: deletionPassword, confirmation: deletionConfirmation, deleteWorkspaceIds: selectedDeleteWorkspaces }),
      });
      const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: { code?: string; message?: string; details?: { organizations?: Array<{ organization_name?: string }> } } };
      if (!response.ok || result.ok === false) {
        if (result.error?.code === 'INVALID_WORKSPACE_SELECTION') throw new Error('A seleção de Workspaces é inválida. Atualize a página e tente novamente.');
        if (result.error?.code === 'WORKSPACE_ADMIN_TRANSFER_REQUIRED') {
          const names = result.error.details?.organizations?.map(item => item.organization_name).filter(Boolean).join(', ');
          throw new Error(names
            ? 'Antes de excluir sua conta, transfira a administração destes Workspaces: ' + names + '.'
            : 'Transfira a administração de todos os seus Workspaces antes de excluir a conta.');
        }
        throw new Error(result.error?.message || 'Não foi possível excluir a conta. Sua solicitação continua pendente.');
      }
      setShowConfirmDelete(false);
      setDeletionPassword('');
      setDeletionConfirmation('');
      await supabase.auth.signOut({ scope: 'global' });
      onSignOut();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível concluir a exclusão.');
    } finally {
      setBusyAction(false);
    }
  };
  const cancelDeletionRequest = async () => {
    setBusyAction(true);
    const { error } = await supabase.rpc('cancel_account_deletion_request');
    setBusyAction(false);
    if (error) { notify('Não foi possível cancelar a solicitação.'); return; }
    setDeleteRequest(false); notify('Solicitação cancelada');
  };
  const restoreMember = async (memberId: string) => {
    if (!organizationId) return;
    const { error } = await supabase.rpc('restore_archived_organization_member',{p_organization_id:organizationId,p_member_id:memberId});
    if (error) {
      const message = error.code === '42501' ? 'Somente administradores podem restaurar membros.' :
        error.code === 'P0002' ? 'O prazo de recuperação expirou ou o registro não existe mais.' :
        'Não foi possível restaurar o membro. Verifique se ele já voltou ao Workspace.';
      notify(message); return;
    }
    setArchivedMembers(items => items.filter(item => item.member_id !== memberId)); notify('Membro restaurado ao Workspace');
  };

  const heading = section ? savedCards.find((item) => item.id === section)?.title : 'Central de configurações';

  return (
    <div className="sc-view">
      <header className="sc-header">
        <div>
          <p className="sc-kicker">CLARITHMIA · PREFERÊNCIAS E CONTROLE</p>
          <h1>{heading}</h1>
          <p className="sc-subtitle">{section ? 'Consulte as informações desta categoria e suas opções disponíveis.' : 'Gerencie sua conta, preferências, privacidade e informações armazenadas.'}</p>
        </div>
        {section && <button className="sc-back" onClick={() => setSection(null)}><ArrowLeft size={15}/> Voltar às configurações</button>}
      </header>

      {!section ? <>
        <section className="sc-panel">
          <div className="sc-panel-heading"><div><span className="sc-eyebrow">PREFERÊNCIAS</span><h2>Conta e funcionamento</h2></div><span className="sc-heading-icon"><Globe2 size={18}/></span></div>
          <div className="sc-tabs" role="tablist">
            <button className={tab === 'account' ? 'active' : ''} onClick={() => setTab('account')}>Conta e idioma</button>
            <button className={tab === 'notifications' ? 'active' : ''} onClick={() => setTab('notifications')}>Notificações</button>
            <button className={tab === 'privacy' ? 'active' : ''} onClick={() => setTab('privacy')}>Privacidade</button>
          </div>
          {tab === 'account' && <div className="sc-settings-list">
            <div className="sc-setting-row"><div className="sc-setting-copy"><strong>Idioma da interface</strong><span>Escolha o idioma utilizado no ClarithmIA nesta conta.</span></div><MetalSelect className="sc-metal-select" ariaLabel="Idioma da interface" value={language} onChange={(value) => { const next = value as Language; onLanguageChange(next); if (preferencesReady) void persistPreferences({ language: next }); }} options={[{ value: 'pt', label: 'Português' }, { value: 'en', label: 'English' }]} /></div>
            <div className="sc-setting-row"><div className="sc-setting-copy"><strong>Workspace</strong><span>Gerencie informações da organização e seus membros.</span></div><button className="sc-inline-action" onClick={onOpenWorkspace}>Abrir Workspace <ChevronRight size={15}/></button></div>
            <div className="sc-setting-row"><div className="sc-setting-copy"><strong>Sessão da conta</strong><span>Encerrar sua sessão neste dispositivo.</span></div><button className="sc-danger-button" onClick={onSignOut}><LogOut size={14}/> Sair da conta</button></div>
          </div>}
          {tab === 'notifications' && <div className="sc-settings-list">
            <p className="sc-section-note">A central reúne alertas importantes, não uma cópia do Inbox. Feedbacks individuais continuam exclusivos do Inbox.</p>
            <div className="sc-notification-group-label">ANÁLISE DE SENTIMENTO · FEEDBACKS</div>
            {([['highPositive','Alta positividade','Avisar quando a análise identificar um nível excepcional de avaliações positivas.'],['highNegative','Alta negatividade','Avisar quando houver concentração ou aumento relevante de avaliações negativas.']] as const).map(([key,label,desc]) => <div className="sc-setting-row" key={key}><div className="sc-setting-copy"><strong>{label}</strong><span>{desc}</span></div><button className={notificationPrefs[key] ? 'sc-switch on' : 'sc-switch'} role="switch" aria-checked={notificationPrefs[key]} onClick={() => toggleNotification(key)}><i/></button></div>)}
            <div className="sc-setting-row sc-frequency-row"><div className="sc-setting-copy"><strong>Frequência do resumo de sentimento</strong><span>Padrão recomendado: resumo semanal, sem alertas por feedback individual.</span></div><MetalSelect className="sc-metal-select" ariaLabel="Frequência do resumo de sentimento" value={sentimentFrequency} onChange={(value) => { const next = value as 'weekly' | 'daily' | 'off'; setSentimentFrequency(next); if (preferencesReady) void persistPreferences({ sentiment_frequency: next }); }} options={[{ value: 'weekly', label: 'Semanal' }, { value: 'daily', label: 'Diário' }, { value: 'off', label: 'Desativado' }]} /></div>
            <div className="sc-notification-group-label">OUTROS ALERTAS</div>
            {([['insights','Insights e relatórios','Atualizações importantes sobre análises, relatórios e tendências.'],['integrations','Integrações','Conexões interrompidas, falhas e ações necessárias.'],['workspace','Workspace e equipe','Atividades administrativas que exigem atenção.'],['product','Novidades do ClarithmIA','Comunicados sobre melhorias e novos recursos.']] as const).map(([key,label,desc]) => <div className="sc-setting-row" key={key}><div className="sc-setting-copy"><strong>{label}</strong><span>{desc}</span></div><button className={notificationPrefs[key] ? 'sc-switch on' : 'sc-switch'} role="switch" aria-checked={notificationPrefs[key]} onClick={() => toggleNotification(key)}><i/></button></div>)}
            <p className="sc-notification-disclaimer">As preferências são salvas na sua conta. A geração e entrega automática dos alertas será ativada quando o sistema de notificações estiver disponível.</p>
          </div>}
          {tab === 'privacy' && <div className="sc-settings-list">
            <div className="sc-privacy-intro"><Shield size={17}/><div><strong>Preferências de privacidade do Workspace</strong><span>Estas opções são armazenadas no Workspace. Elas ainda não substituem as permissões efetivas de acesso aplicadas nas consultas e APIs; não use estes seletores como controle de segurança.</span></div></div>
            {([['feedback','Feedbacks individuais'],['reports','Relatórios e exportações'],['insights','Insights e análises'],['integrations','Detalhes técnicos das integrações']] as const).map(([key,label]) => <div className="sc-setting-row" key={key}><div className="sc-setting-copy"><strong>{label}</strong><span>Disponibilidade padrão para membros autorizados.</span></div><button className={privacyPrefs[key] ? 'sc-switch on' : 'sc-switch'} role="switch" aria-checked={privacyPrefs[key]} onClick={() => togglePrivacy(key)}><i/></button></div>)}
            <div className="sc-individual-access"><div><strong>Exceções individuais por membro</strong><span>Configuração específica para cada integrante do Workspace.</span></div><button className="sc-inline-action" onClick={onOpenWorkspace}>Gerenciar membros <ChevronRight size={14}/></button></div>{privacyError && <Notice>Não foi possível carregar as preferências salvas. Confira sua permissão de administrador e tente novamente.</Notice>}<Notice>As preferências são administrativas e exigem perfil administrador. A segurança efetiva continua sendo aplicada pelas políticas RLS, independentemente destes seletores.</Notice>
          </div>}
        </section>

        <section className="sc-saved-section">
          <div className="sc-section-heading"><div><span className="sc-eyebrow">INVENTÁRIO</span><h2>Informações salvas</h2><p>Apresentações organizadas dos dados vinculados à sua conta e ao Workspace.</p></div><span className="sc-heading-icon"><LockKeyhole size={18}/></span></div>
          <div className="sc-saved-grid">
            {savedCards.map(({ id, title, description, icon: Icon }) => <button className="sc-saved-card" key={id} onClick={() => setSection(id)}><span className="sc-saved-icon"><Icon size={19}/></span><span className="sc-saved-copy"><strong>{title}</strong><small>{description}</small></span><span className="sc-saved-count">{id === 'members' ? archivedMembers.length : id === 'integrations' ? integrationInventory.length : id === 'secrets' ? integrationInventory.reduce((n,item)=>n+(item.secret_types||[]).length,0) : 1}</span><ChevronRight className="sc-saved-chevron" size={17}/></button>)}
          </div>
          <p className="sc-inventory-footnote"><LockKeyhole size={12}/> Os registros exibidos vêm do Workspace. Segredos nunca são revelados nesta área.</p>
        </section>
      </> : <section className="sc-panel sc-detail-panel">
        {section === 'members' && <><div className="sc-detail-intro"><span className="sc-detail-icon"><Users size={20}/></span><div><h2>Membros preservados</h2><p>Contas removidas do Workspace que poderão ser restauradas posteriormente.</p></div></div><div className="sc-retention-notice"><span className="sc-retention-mark"><Trash2 size={16}/></span><div><strong>Recuperação disponível por até 7 dias</strong><p>Após a remoção, o vínculo fica arquivado por até 7 dias. Registros vencidos são eliminados quando a lista de recuperação é consultada; ainda não há uma rotina independente de limpeza agendada.</p><small>O prazo começa na data em que o membro é removido do Workspace.</small></div></div>{archivedMembers.length===0?<div className="sc-empty-state"><Users size={27}/><strong>Nenhum membro salvo disponível</strong><span>Não há membros removidos dentro do prazo de recuperação.</span></div>:<div className="sc-action-preview"><span>MEMBROS RECUPERÁVEIS · ATÉ 7 DIAS</span>{archivedMembers.map(member=><div key={member.member_id}><div><strong>{member.full_name||member.email}</strong><small>{member.email} · {member.role}</small><small className="sc-retention-countdown">Expira em {new Date(member.expires_at).toLocaleString()}</small></div><button className="sc-restore-button" onClick={()=>void restoreMember(member.member_id)}>Resgatar</button></div>)}</div>}{archiveError && <Notice>Não foi possível carregar os membros arquivados. Esta área exige perfil administrador.</Notice>}</>}
        {section === 'integrations' && <><div className="sc-detail-intro"><span className="sc-detail-icon"><Unplug size={20}/></span><div><h2>Conexões armazenadas</h2><p>Resumo das integrações vinculadas ao Workspace.</p></div></div>{integrationInventory.length===0?<div className="sc-empty-state"><Unplug size={27}/><strong>Nenhuma integração encontrada</strong><span>Não há integrações cadastradas neste Workspace.</span></div>:<div className="sc-action-preview"><span>INTEGRAÇÕES DO WORKSPACE</span>{integrationInventory.map(item=><div key={item.integration_id}><div><strong>{item.display_name}</strong><small>{item.provider} · {item.status}</small><small>Tipos de credencial: {(item.secret_types||[]).length}</small></div></div>)}</div>}{inventoryError && <Notice>Não foi possível carregar o inventário. A listagem de credenciais requer perfil administrador.</Notice>}<Notice>Esta área é somente de consulta. Para desconectar ou substituir credenciais, utilize a área de integrações.</Notice></>}
        {section === 'secrets' && <><div className="sc-detail-intro"><span className="sc-detail-icon"><Webhook size={20}/></span><div><h2>Credenciais e dados técnicos</h2><p>Valores protegidos utilizados pelas integrações conectadas.</p></div></div><div className="sc-secret-list">{integrationInventory.flatMap(item=>(item.secret_types||[]).map((secret:string)=><div className="sc-secret-row" key={item.integration_id+secret}><div><strong>{item.display_name} · {secret}</strong><span>{item.provider} · Credencial protegida</span></div><span className="sc-secret-value">Armazenada</span><button className="sc-icon-action" disabled title="O valor original não pode ser revelado"><Eye size={15}/></button><button className="sc-icon-action" disabled title="Use a rotação de segredos na área de integrações"><Copy size={15}/></button></div>))}</div><Notice>Segredos que não puderem ser recuperados com segurança terão opção de substituição, sem revelar o valor original.</Notice></>}
        {section === 'sensitive' && <><div className="sc-detail-intro"><span className="sc-detail-icon"><Shield size={20}/></span><div><h2>Dados da conta</h2><p>Informações de identificação e segurança da sua conta.</p></div></div><div className="sc-sensitive-list"><div className="sc-sensitive-row"><div><small>E-MAIL DA CONTA</small><strong>{email || 'E-mail indisponível'}</strong></div><button className="sc-inline-action" onClick={copyEmail}><Copy size={14}/>{showEmailCopied ? 'Copiado' : 'Copiar'}</button></div><div className="sc-sensitive-row"><div><small>SENHA</small><strong>••••••••••••••••</strong><span>A senha nunca é exibida nesta área.</span></div><button className="sc-danger-button" onClick={() => setShowPasswordPanel(!showPasswordPanel)}><KeyRound size={14}/> Mudar senha</button></div>{showPasswordPanel && <div className="sc-password-panel"><strong>Alteração de senha</strong><p>Use pelo menos 12 caracteres.</p><label>Nova senha<input type="password" autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label><label>Confirmar nova senha<input type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label><button className="sc-danger-button" disabled={busyAction||!newPassword||!confirmPassword} onClick={()=>void changePassword()}>{busyAction?'Salvando…':'Atualizar senha'}</button></div>}<div className="sc-sensitive-row sc-delete-row"><div><small>ÁREA DE RISCO</small><strong>Apagar conta</strong><span>A exclusão é definitiva e exige a senha atual e confirmação explícita. Os dados compartilhados dos Workspaces são preservados.</span></div>{deleteRequest?<><button className="sc-danger-button" onClick={() => { setSelectedDeleteWorkspaces([]); setShowConfirmDelete(true); }}><Trash2 size={14}/> Continuar exclusão</button><button className="sc-inline-action" onClick={()=>void cancelDeletionRequest()}>Cancelar solicitação</button></>:<button className="sc-danger-button" onClick={() => { setSelectedDeleteWorkspaces([]); setShowConfirmDelete(true); }}><Trash2 size={14}/> Excluir conta</button>}</div></div><Notice>A senha é atualizada diretamente pelo Supabase Auth e nunca é lida nem armazenada pela aplicação. A exclusão exige reautenticação, confirmação explícita e transferência prévia da administração de qualquer Workspace em que você seja o último administrador.</Notice></>}
      </section>}

      {showConfirmDelete && <div className="sc-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busyAction) setShowConfirmDelete(false); }}><div className="sc-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="sc-delete-title"><button className="sc-modal-close" onClick={() => !busyAction && setShowConfirmDelete(false)} aria-label="Fechar"><X size={17}/></button><span className="sc-danger-mark"><Trash2 size={20}/></span><h2 id="sc-delete-title">Excluir conta permanentemente?</h2><p>Esta ação é irreversível. Seus dados pessoais, preferências e vínculos de acesso serão removidos. Workspaces selecionados também serão apagados permanentemente, incluindo feedbacks, integrações, credenciais, membros e configurações. Workspaces não selecionados serão preservados; se você for o último administrador deles, transfira a administração antes.</p>{deletionWorkspaces.length > 0 && <fieldset className="sc-delete-workspaces"><legend>Workspaces que deseja excluir</legend><span>Selecione apenas os espaços que realmente deseja apagar junto com sua conta.</span>{deletionWorkspaces.map(workspace => <label key={workspace.id}><input type="checkbox" checked={selectedDeleteWorkspaces.includes(workspace.id)} disabled={busyAction} onChange={event=>setSelectedDeleteWorkspaces(current=>event.target.checked?[...current,workspace.id]:current.filter(id=>id!==workspace.id))}/><span><strong>{workspace.name}</strong><small>{workspace.lastAdmin?'Você é o único administrador':'Você é administrador'}</small></span></label>)}</fieldset>}<label>Senha atual<input type="password" autoComplete="current-password" value={deletionPassword} onChange={e=>setDeletionPassword(e.target.value)} disabled={busyAction}/></label><label>Digite EXCLUIR para confirmar<input type="text" autoComplete="off" value={deletionConfirmation} onChange={e=>setDeletionConfirmation(e.target.value.toUpperCase())} disabled={busyAction}/></label><div><button className="sc-secondary-button" disabled={busyAction} onClick={() => setShowConfirmDelete(false)}>Cancelar</button><button className="sc-danger-button" disabled={busyAction||!deletionPassword||deletionConfirmation!=='EXCLUIR'} onClick={()=>void submitDeletionRequest()}>{busyAction?'Excluindo…':'Excluir definitivamente'}</button></div></div></div>}
      {toast && <div className="sc-toast"><Check size={15}/>{toast}</div>}
    </div>
  );
}
