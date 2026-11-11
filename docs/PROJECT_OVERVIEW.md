# ClarithmIA

## Visão geral
ClarithmIA é uma plataforma SaaS de inteligência de feedback e experiência do cliente. O objetivo é reunir opiniões recebidas de diferentes canais, organizar e analisar esse conteúdo e transformá-lo em indicadores e insights úteis para equipes e organizações.

## Principais módulos
- **Contas e organizações:** cadastro, autenticação, onboarding, membros e permissões.
- **Fontes de dados:** conexão de canais, ingestão, normalização e persistência de feedbacks.
- **Análise:** classificação de sentimento, temas, intenção, urgência e identificação de prioridades.
- **Painéis e relatórios:** inbox, filtros, métricas, tendências e relatórios executivos.
- **Integrações:** conectores e webhooks para receber dados de serviços externos.
- **Planos e notificações:** limites por plano, cobrança e comunicações transacionais.

## Arquitetura
- **Frontend e backend:** aplicação web e funções de API hospedadas na Vercel.
- **Dados e autenticação:** Supabase, incluindo PostgreSQL, Auth e políticas de acesso.
- **Email transacional:** integração com Resend em avaliação/implementação; domínio próprio e configuração SMTP personalizada dependem da disponibilidade de um domínio.
- **CI e validação:** GitHub Actions, testes automatizados e Preview Deployments da Vercel.

## Segurança e isolamento
O sistema é multi-organização (multi-tenant). Os dados e operações devem respeitar o contexto da organização, suas associações e permissões. Políticas RLS, validação de autorização no backend e testes de isolamento entre organizações são requisitos essenciais. Segredos de servidor nunca devem ser expostos ao frontend.

## Ambientes e estratégia de branches
- Repositório: `clarithmia-Saa/ClarithmIA-`.
- Branch de desenvolvimento e validação: `test/vercel-multitenant`.
- Branch de produção: `main`.
- Supabase de teste: projeto `gzxvyfhaxeyurdkqdvwm` (ClarithmIA-SaaS).
- Supabase principal: projeto `tawvmtfqvcniaoqovpzq` (clarithmia@gmail.com's Project).
- Vercel: projeto `prj_f5tiHw94eaFsiFKCCbJ4SdTymT9f`.

Toda mudança deve ser desenvolvida e validada primeiro na branch de teste e, quando aplicável, no Supabase secundário. A `main` e o Supabase principal só podem ser alterados com autorização explícita. Merge não é automático: exige revisão, evidências de CI/deploy e autorização explícita para o PR correspondente.

## Histórico recente e estado confirmado (11/11/2026)

### Concluído
1. O PR #10 integrou 14 commits de `test/vercel-multitenant` em `main`, pelo merge commit `e2adb19519c328f486505e498c8494246dd55fb2`.
2. O workflow geral da Main associado à integração anterior concluiu com sucesso.
3. O deploy de produção associado ao PR #10 ficou `READY`, com alias `https://clarithm-ia.vercel.app`.
4. Foi identificada uma divergência entre os prefixos de três migrations locais e as versões já registradas no histórico remoto do Supabase principal.
5. Em `fix/migration-version-alignment`, os três arquivos de migration foram renomeados para corresponder às versões remotas `20261104142459`, `20261104142523` e `20261104142550`. O SQL foi preservado; a alteração foi somente de nomes de arquivos.

### Em aberto / limitações
- PR #11 — [Fix Supabase migration version correspondence](https://github.com/clarithmia-Saa/ClarithmIA-/pull/11) — permanece aberto, direcionado à `main`, ainda sem merge. A validação GitHub Actions do commit `0c14797fff0af7b5cc36813b6f4d559c4d1c715f` concluiu com sucesso.
- O Preview da Vercel do PR #11 ficou `READY`.
- O check de Supabase Preview não foi executado porque a criação de Preview Branches está desativada. Não habilitar esse recurso nem gerar custos sem autorização.
- O histórico do Supabase principal foi consultado e apresentou 11 migrations. As três versões de integração acima estão registradas remotamente.
- A consulta ao Supabase de teste retornou erro de permissão; portanto, seu estado atual ainda precisa ser confirmado.
- A correção de correspondência não aplicou migrations nem alterou qualquer banco de dados.
- As migrations de teste consideradas descartáveis não devem ser removidas do histórico remoto sem identificação, verificação e autorização específicas.

## Próximas fases — ordem de execução

### Fase 1 — Fechar a consolidação técnica
1. Revisar o PR #11 e confirmar que o diff contém somente os três renames esperados.
2. Confirmar CI e Preview atuais do PR #11.
3. Apresentar o resultado e aguardar autorização explícita antes do merge.
4. Após eventual merge autorizado, verificar o commit resultante em `main` e repetir a conferência do histórico de migrations do Supabase principal, sem aplicar migrations automaticamente.

### Fase 2 — Revalidar ambientes e configuração
1. Recuperar/confirmar permissão de leitura do Supabase de teste.
2. Comparar configuração e histórico de migrations entre os ambientes, distinguindo diferenças intencionais de resíduos.
3. Auditar variáveis de ambiente e integrações GitHub Actions/Vercel, sem expor valores secretos.
4. Manter Preview Branches do Supabase desativado enquanto houver restrição de custo; usar validações estáticas e consultas somente de leitura quando possível.

### Fase 3 — Validar segurança multi-tenant
1. Testar autenticação e associação de usuários a organizações.
2. Verificar autorização no backend e políticas RLS.
3. Executar testes negativos de acesso cruzado entre organizações e de permissões por papel.
4. Registrar evidências e corrigir falhas primeiro na branch de teste.

### Fase 4 — Validar funcionalidades centrais
1. Testar ingestão, normalização, persistência e deduplicação de feedbacks.
2. Validar conectores e webhooks com contas de teste.
3. Avaliar classificação por IA, temas, sentimento, intenção e urgência.
4. Validar inbox, filtros, painéis, métricas, relatórios e exportações.

### Fase 5 — Completar operação SaaS
1. Validar planos, limites e cobrança.
2. Finalizar emails transacionais e notificações.
3. Revisar observabilidade, logs, backups, recuperação e plano de rollback.
4. Executar testes de regressão, desempenho e segurança antes de qualquer release.

### Fase 6 — Preparação e release de produção
1. Fazer auditoria final da branch de teste e dos recursos externos.
2. Revisar o PR de release, CI, deploy e diferenças de banco.
3. Obter autorização explícita para merge e para qualquer alteração no Supabase principal.
4. Após release, verificar deploy, rotas críticas, autenticação, integrações e sinais de erro.

## Regras de segurança operacional
- Não fazer merge, alterar `main`, aplicar migrations ou modificar o Supabase principal sem autorização explícita.
- Não apagar migrations nem reescrever histórico remoto como limpeza automática.
- Não considerar Preview de Supabase como obrigatório enquanto o recurso estiver desativado por custo; registrar essa limitação claramente.
- Não declarar uma etapa concluída sem evidência verificável.
- Segredos e tokens nunca devem ser incluídos neste documento, commits, logs públicos ou frontend.

## Estado e limites
Este documento registra o plano e o estado observado em 11/11/2026. Não significa que todos os módulos do produto estejam concluídos. Atualizar esta seção após cada marco com links, commits, execuções e resultados verificáveis.
