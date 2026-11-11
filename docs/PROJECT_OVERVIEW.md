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
4. O PR #11 (`Fix Supabase migration version correspondence`) foi revisado e mergeado em 11/11/2026.
   - Merge commit: `891f065ea2b263848c0be8f80ea0f7dafb3e187a`.
   - Branch de origem: `fix/migration-version-alignment`; destino: `main`.
   - CI do commit de origem `0c14797fff0af7b5cc36813b6f4d559c4d1c715f` concluiu com sucesso.
   - O PR alterava três arquivos de migrations apenas por renomeação, com zero adições e zero remoções de linhas SQL.
5. Os arquivos de integração agora correspondem às versões já registradas no histórico remoto do Supabase principal: `20261104142459_integration_foundation.sql`, `20261104142523_integration_atomic_operations.sql` e `20261104142550_integration_secret_context_aad.sql`.

### Em aberto / limitações
- O merge do PR #11 alterou o código/documentação de migrations na `main`, mas **não aplicou migrations nem alterou o banco Supabase**.
- O Preview da Vercel do PR #11 ficou `READY`; isso não substitui uma verificação pós-merge da produção.
- O check de Supabase Preview não foi executado porque a criação de Preview Branches está desativada. Não habilitar esse recurso nem gerar custos sem autorização.
- O histórico do Supabase principal foi consultado antes do merge e apresentou 11 migrations, incluindo as três versões de integração acima. Recomenda-se repetir a consulta somente de leitura após o merge para confirmar o estado atual.
- A consulta ao Supabase de teste retornou erro de permissão; portanto, seu estado atual ainda precisa ser confirmado.
- Nenhuma migration foi aplicada como parte do PR #11.
- As migrations de teste consideradas descartáveis não devem ser removidas do histórico remoto sem identificação, verificação e autorização específicas.

## Atualização — auditoria multi-tenant (11/11/2026)

### Política de custo do projeto
- O ClarithmIA deve ser desenvolvido e operado com recursos gratuitos. Recursos pagos não são requisitos nem bloqueadores; quando relevantes, serão apenas documentados como opções.
- Supabase Leaked Password Protection depende do plano Pro ou superior, conforme a documentação oficial. Não habilitar nem recomendar upgrade como requisito: manter o projeto gratuito e registrar o aviso do Advisor como limitação conhecida.
- Supabase Preview Branches permanecem desativadas para evitar custos.

### Correção aplicada no ambiente de teste
- Criada a migration `20261111170107_add_composite_fk_indexes.sql` na branch `test/vercel-multitenant`.
- Aplicada somente no Supabase de teste `gzxvyfhaxeyurdkqdvwm`; versão registrada: `20261111170107` (`add_composite_fk_indexes`).
- Índices criados e verificados:
  - `integration_secrets_integration_org_idx` em `(integration_id, organization_id)`.
  - `integration_sync_runs_integration_org_idx` em `(integration_id, organization_id)`.
- Nenhuma alteração na `main` ou no Supabase principal.

### Revisão de segurança
- `integration_secrets` continua com RLS habilitada, sem políticas para acesso direto; não abrir acesso a usuários comuns.
- `provision_organization` permanece SECURITY DEFINER e executável por `authenticated`, conforme previsto na migration existente e necessário ao fluxo RPC de onboarding. O backend valida o JWT com Supabase Auth e encaminha o token do próprio usuário; não usa service_role. Não revogar EXECUTE sem substituir o fluxo por desenho equivalente.
- Advisor ainda aponta o aviso de SECURITY DEFINER como revisão contextual e RLS sem policy como informativo/intencional.
- Leaked Password Protection permanece desativado por ser recurso pago (Pro+).
- Performance Advisor deixou de apontar FKs sem índice. Ainda lista 11 índices como não utilizados; não removidos, pois métricas de uso em banco de teste vazio não justificam exclusão.

### Validação pendente
- Os testes HTTP/RLS multi-tenant existentes exigem dois usuários de teste, duas organizações e credenciais/secrets dedicados; não foram executados neste ambiente por falta de configuração dessas credenciais.
- A execução real com duas contas distintas continua necessária antes de declarar isolamento multi-tenant validado de ponta a ponta.
- Reexecutar CI da branch e revisar o resultado após os commits de correção.

## Próximas fases — ordem de execução

### Fase 1 — Verificação pós-merge
1. Confirmar que o PR #11 está fechado como merged e que o commit `891f065ea2b263848c0be8f80ea0f7dafb3e187a` está na `main`.
2. Verificar a execução de CI e o deploy de produção disparados após o merge.
3. Consultar o histórico de migrations do Supabase principal em modo somente leitura e comparar com os arquivos da `main`.
4. Não aplicar migrations automaticamente; reportar qualquer divergência antes de agir.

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
Este documento registra o plano e o estado observado em 11/11/2026. O PR #11 foi mergeado, mas a verificação pós-merge de CI/deploy e a conferência atual do banco ainda são passos pendentes. O documento não significa que todos os módulos do produto estejam concluídos. Atualizar esta seção após cada marco com links, commits, execuções e resultados verificáveis.
