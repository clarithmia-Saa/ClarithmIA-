# Inbox — roadmap de implementação e operação

**Atualizado:** 10/12/2026  
**Branch:** `test/vercel-multitenant`  
**Escopo:** somente módulo Inbox.

## Estado confirmado

### Bloco A — processamento automático de IA

- [x] O gatilho `feedback_enqueue_inbox_ai` cria um job quando um feedback é inserido.
- [x] A API centralizada `/api/inbox/process` autentica com `INBOX_WORKER_SECRET` e o bypass de proteção da Vercel; não foi criada outra função serverless.
- [x] O worker reivindica no máximo 1 job por execução. A função SQL permite até 3, mas o consumidor permanece deliberadamente limitado a 1 para controlar carga.
- [x] Falhas são reagendadas com backoff exponencial limitado e até 5 tentativas. Jobs abandonados podem ser recuperados após expirar o lease.
- [x] Agendamento Supabase de teste `clarithmia-inbox-ai-worker` a cada minuto, com URL e segredos lidos do Vault. Nenhum segredo é escrito no cron command.
- [x] Verificação real em 10/12/2026: três chamadas agendadas consecutivas responderam HTTP 200, cada uma com `claimed=1, completed=1, failed=0`. A fila passou de 1 concluído/18 pendentes para 4 concluídos/15 pendentes.
- [x] A análise e o rascunho automático foram executados. O rascunho permanece pendente de revisão humana; o worker não envia respostas.
- [x] O handler de falha tem deadline curto independente para registrar retry mesmo quando a chamada de IA consome o prazo principal.
- [x] A rota permanece dentro da API centralizada em `api/index.ts`, preservando o teto de 12 funções serverless.

### Sincronização entre bancos

- [x] Banco de teste `gzxvyfhaxeyurdkqdvwm`: `pg_cron`, `pg_net`, Vault e cron do worker configurados.
- [x] Banco principal `tawvmtfqvcniaoqovpzq`: funções centrais do Inbox e retenção conferidas; extensão `pg_net` habilitada para manter a capacidade de infraestrutura equivalente.
- [ ] Não ativar o cron de IA no banco principal ainda: não há os três segredos operacionais Inbox no Vault principal nem configuração Preview/Production equivalente validada para esse banco. Não reutilizar credenciais do Preview no banco principal.
- [x] Cron diário de retenção `clarithmia-inbox-retention` permanece ativo nos dois bancos.

## Auditoria complementar — 10/12/2026 11:02 BRT

- [x] Fila no banco de teste esvaziada: 19 concluídos, 0 pendentes, 0 em processamento e 0 falhas na consulta.
- [x] `pg_cron` e `pg_net` presentes nos dois bancos.
- [x] Cron de IA ativo somente no teste; o principal não possui jobs Inbox de processamento.
- [x] Vault de teste contém os três nomes de segredos operacionais. Vault principal não contém esses segredos.
- [x] Último Preview observado READY, commit `b7c893d8022956f0fb214532456af9902b7f430f`.
- [!] A rotina `apply_inbox_retention()` redige o feedback aos 30 dias, mas não limpa `inbox_internal_comments.body` nem `inbox_ticket_comments.body`. Também não há arquivamento implementado em `inbox_feedback_state`.
- [!] A limpeza de 90 dias atualmente trata análise e sugestões, mas não cobre integralmente comentários de ticket, comentários internos e todos os corpos de respostas. Corrigir isso antes de declarar retenção completa.
- [!] A ativação no banco principal está bloqueada por isolamento de ambiente: o Vault principal está vazio para o Inbox e as credenciais Preview existentes apontam para o banco de teste. Copiar cron/segredos sem separar endpoint e credenciais faria o worker atingir o banco errado.

## Próximas etapas — apenas Inbox

### Bloco B — retenção e arquivamento
- [x] Decisão de retenção: manter a linha operacional com conteúdo e identificadores diretos irrecuperavelmente redigidos após 30 dias. Exclusão física não será usada enquanto tickets e histórico dependerem da FK com `ON DELETE CASCADE`.
- [x] Rotina `apply_inbox_retention()` ampliada nos dois bancos: redige comentários internos e de tickets aos 90 dias, limpa snapshots/corpos de respostas e dados de entrega, além de sugestões e inteligência derivada.
- [x] Preservada a linha relacional do feedback após 30 dias para não apagar tickets/histórico; o conteúdo original e identificadores diretos são redigidos.
- [ ] Validar com registros de teste controlados os casos-limite de 30/90 dias e todos os dados derivados, antes de declarar retenção encerrada.
- [x] Backend de arquivamento aplicado nos dois bancos: `is_archived`, `archived_at`, `archive_expires_at`, constraint de no máximo 90 dias, índice de expiração e RPCs autenticadas `archive_inbox_feedback`/`unarchive_inbox_feedback` com verificação de papel editor.
- [x] Rotina diária de retenção desfaz o estado de arquivado ao atingir `archive_expires_at`, sem apagar o feedback ou suas relações.
- [x] Integrar as RPCs à interface: ação arquivar/restaurar nos detalhes, ocultar arquivados da lista padrão e alternar para a visão de arquivados pelo botão junto ao contador de feedbacks.
- [ ] Validar fluxo completo com usuário editor e usuário sem permissão, inclusive estados vazios e troca entre Inbox/Arquivados.
- [ ] Validar com registros controlados os limites de 30/90 dias e idempotência da rotina.
- [ ] Validar notificações de retenção sem spam.

### Bloco C — sincronização operacional principal
- [ ] Provisionar segredos próprios no Vault principal e URL de worker apontando para deployment/ambiente ligado ao banco principal, com isolamento de credenciais e autorização explícita do ambiente.
- [ ] Ativar cron de IA no principal somente após validar endpoint, proteção Vercel, credenciais, smoke test e ausência de risco de processar dados do ambiente errado.
- [ ] Testar fila, retries e retenção nos dois bancos.

### Bloco D — experiência Inbox
- [ ] Filtros visíveis compactos por período/visão e filtros avançados discretos; hoje a interface tem apenas sentimento, canal e busca textual.
- [ ] Estados de IA: analisado, pendente, falhou e precisa sincronizar.
- [ ] Priorizar feedback sem ação solicitada e destacar tickets/solicitações de recurso.
- [ ] Manter IDs técnicos discretos nos detalhes.
- [ ] Revisar timeline, comentários, tickets e notificações.

## Limites e decisões de produto

- Feedback original: até 30 dias.
- Inteligência derivada: até 90 dias.
- Arquivamento: somente por solicitação, máximo de 90 dias.
- Rascunhos de IA nunca são enviados automaticamente; aprovação humana permanece obrigatória.
- Para volumes/picos, o worker começa com 1 job por minuto e 1 job por execução. Aumentar throughput somente após medir duração, erros, custos e concorrência.
- Comentários artificiais de anúncio/“palavra mágica para ganhar link” devem ser descartados na ingestão antes de consumir capacidade de IA.
- Alternativa futura Enterprise: inteligência anual e retenção operacional de feedbacks organizada por semestre.

## Implementação de retenção — 10/12/2026

- [x] Migration `inbox_retention_complete_related_content` aplicada no banco de teste e no principal.
- [x] Verificação nos dois bancos: rotina inclui `inbox_internal_comments`, `inbox_ticket_comments` e expiração de respostas aos 90 dias.
- [x] Cron diário de retenção continua ativo em ambos (`03:30 UTC`).
- [x] Arquivamento manual com expiração máxima de 90 dias implementado posteriormente; ver seção “Arquivamento — implementação de backend 10/12/2026”.
- [ ] Testes de retenção com dados controlados e verificação de notificações ainda pendentes.

## Arquivamento — implementação de backend 10/12/2026

- [x] Colunas e constraint de arquivamento aplicadas no teste e principal.
- [x] RPCs autenticadas para arquivar/restaurar; autorização exige papel `editor` na organização e valida pertencimento do feedback.
- [x] Expiração automática conectada à rotina diária, com restauração do estado ao completar 90 dias.
- [x] Verificação estrutural nos dois bancos: 3 colunas, 2 RPCs, rotina com hook de expiração e cron de retenção ativo.
- [x] Interface conectada às RPCs: botão Arquivados junto ao contador, filtro de listagem e ações Arquivar/Restaurar nos detalhes.
- [ ] Teste end-to-end no Preview com autenticação e permissões reais ainda pendente.

## Registro de 10/12/2026

- Deploy Preview verificado READY no commit `ccb6fbc78017284e685f1f60163b8d1e12646e19`.
- O worker respondeu HTTP 200 em execuções acionadas pelo cron; 3 jobs concluídos nas três execuções observadas, sem falhas.
- Havia 15 jobs pendentes após o teste; o cron continua processando no ritmo conservador de 1 job/minuto.
- Nenhuma resposta foi enviada automaticamente.
- Nenhuma alteração em Production/Vercel Production.


## Ajuste visual — contador e filtros (10/12/2026)

- [x] Contador de feedbacks reposicionado na coluna esquerda do cabeçalho, junto ao título e subtítulo.
- [x] Navegação Arquivados/Voltar ao Inbox movida para dentro do card de filtros, no grupo de visualização.
- [x] Alternância preserva a lógica existente de exibir feedbacks arquivados ou ativos; filtros de sentimento, canal e pesquisa permanecem disponíveis.
- [x] Grupo de visualização responsivo em telas menores.
- [x] Validação numérica do ID no handler de arquivamento conferida; expressão regex corrigida para permitir chamada das RPCs.
- [ ] Validar visualmente em Preview desktop/mobile e testar arquivar/restaurar com usuário editor e usuário sem permissão.


## Refinamento visual do Inbox mobile — 10/12/2026

- [x] Aumentado o respiro entre subtítulo e contador de feedbacks, preservando a proximidade com o cabeçalho.
- [x] Grupo Visualização redesenhado como faixa compacta com rótulo à esquerda e controle de alternância à direita.
- [x] Estados ativo/inativo, hover e foco visível diferenciados sem transformar o controle em um botão largo isolado.
- [ ] Conferir visualmente no Preview em larguras mobile e desktop.


## Consolidação de estado e validação — 10/12/2026 13:21 BRT

Esta seção prevalece sobre itens antigos contraditórios acima.

### Confirmado nesta conferência
- [x] Branch de trabalho continua sendo `test/vercel-multitenant`.
- [x] Refinamento visual de contador e alternador Arquivados foi publicado em Preview; deployment do commit `5ef503d1ef3483dff87471b66a138a3ef30a1cbc` está READY.
- [x] Atualização documental no commit `8d33c94146bf750ace44803f95c7687564f601ad` também tem deployment Preview READY.
- [x] RPCs `archive_inbox_feedback` e `unarchive_inbox_feedback` existem nos dois bancos; são SECURITY INVOKER, exigem usuário autenticado e papel editor na organização.
- [x] A rotina `apply_inbox_retention()` existe nos dois bancos e inclui redação do feedback aos 30 dias, inteligência/comentários/respostas aos 90 dias e expiração do arquivamento.
- [x] Cron diário `clarithmia-inbox-retention` está ativo nos dois bancos (03:30 UTC). Última execução consultada no teste: succeeded.
- [x] Banco de teste contém 71 feedbacks, nenhum com idade superior a 30 dias na consulta; não há registros naturais elegíveis para provar a redação por idade.
- [x] Banco principal não contém feedbacks no momento da consulta.
- [x] No banco de teste, as duas associações organizacionais existentes têm papel admin; não foi identificado usuário editor ou membro sem permissão para teste end-to-end. Não simular identidades nem alterar papéis reais para forçar um teste.
- [x] O worker automático permanece ativo apenas no banco de teste. O banco principal não tem cron de IA e não deve ser ativado até existir Vault e endpoint/credenciais próprios e isolados.
- [x] A tabela genérica `notifications` existe, mas esta conferência não confirmou um fluxo específico de notificações de retenção nem política anti-spam.

### Pendências reais — não marcar como concluídas sem prova
- [ ] Teste end-to-end de arquivar/restaurar no Preview com sessão real de editor.
- [ ] Teste negativo com usuário autenticado sem papel editor, confirmando erro de autorização.
- [ ] Testes controlados e reversíveis dos limites de 30/90 dias, incluindo comentários, tickets, rascunhos e dados derivados. Os dados atuais não oferecem amostras naturais vencidas.
- [ ] Implementar/confirmar desenho de notificações de retenção com deduplicação e frequência limitada; a existência da tabela notifications, isoladamente, não prova esse fluxo.
- [ ] Validar visualmente o último refinamento em viewport mobile e desktop autenticados.
- [ ] Preparar ativação do worker no banco principal somente após provisionamento independente de Vault, URL e segredos, seguido de smoke test isolado.

### Segurança e escopo
- Não foram alterados dados de feedback, papéis de usuários, cron, Vault ou configurações Production durante esta conferência.
- Não foram executados testes destrutivos nem criados usuários artificiais.
- Não ativar o worker no banco principal nem reutilizar segredos do Preview.
- Manter o teto de 12 funções serverless; o worker segue na API centralizada.


## Ação discreta de arquivamento nos detalhes — 10/12/2026

- [x] A ação Arquivar/Restaurar foi movida para o cabeçalho dos detalhes, junto aos controles de navegação e fechamento, como botão compacto com ícone e tooltip/aria-label.
- [x] O botão reflete o estado atual: arquivar na Inbox e restaurar na visualização de Arquivados.
- [x] Removida a ação duplicada e mais proeminente da grade de Ações rápidas.
- [ ] Validar visualmente e funcionalmente no Preview com sessão autenticada.


## Correção do arquivamento e indicador de retenção — 10/12/2026

- [x] Corrigido o contexto multi-tenant: Inbox agora recebe o `organizationId` ativo do Dashboard, em vez de inferir organização consultando associações e exigir exatamente uma. Essa condição impedia a operação para usuários multi-organização e podia deixar o ID nulo.
- [x] Estado do Inbox é carregado validando associação do usuário ao Workspace atualmente selecionado.
- [x] Erros da RPC são registrados com código/detalhes e apresentados no modal com mensagem específica para falta de sessão, permissão, feedback inexistente ou falha SQL.
- [x] Adicionado indicador discreto da data em que o conteúdo original será anonimizado/removido, calculado como `receivedAt + 30 dias`, com dias restantes.
- [x] Texto esclarece que o conteúdo é anonimizado; o registro operacional não é fisicamente excluído nessa etapa.
- [ ] Testar arquivar/restaurar com sessão autenticada no Preview; confirmar o caso de papel sem permissão.
- [ ] Verificar visualmente o indicador em mobile e desktop.


## Correção do histórico de arquivamento e layout da retenção — 10/12/2026 13:55 BRT

- [x] Causa confirmada nos dois bancos: as RPCs gravavam `feedback_archived` e `feedback_unarchived`, mas a constraint `inbox_activity_event_type_check` aceitava somente seis eventos anteriores.
- [x] Migration `inbox_activity_archive_event_types` criada na branch e aplicada nos bancos de teste e principal; agora a constraint aceita os dois eventos de arquivamento, sem alterar autorização SECURITY INVOKER ou regras de papel.
- [x] Constraint consultada novamente nos dois bancos e confirmada com os oito eventos permitidos.
- [x] Indicador de retenção reorganizado em grade: ícone à esquerda, data alinhada à direita e nome do prazo em linha própria; contador permanece compacto.
- [ ] Aguardar Preview READY e validar arquivar/restaurar com sessão autenticada. A validação estrutural da constraint não substitui teste end-to-end.


## Ajuste responsivo do aviso de retenção — 10/12/2026

- [x] Reposicionado o aviso de remoção para a mesma faixa dos filtros de fonte, sentimento e categoria.
- [x] Ícone integrado ao texto: “Conteúdo removido” / “em [data]”.
- [x] Faixa com quebra automática e sem divisória visível; filtros e aviso passam para novas linhas quando a largura disponível não comporta ambos, evitando sobreposição.
- [ ] Validar visualmente no Preview em larguras mobile e desktop.

## Retenção unificada e ciclo de arquivamento — 10/12/2026

### Regra aprovada
- [x] Visualização normal: informativo único “Conteúdo removido em [data]”, contagem regressiva de 30 dias e ícone de documento.
- [x] Visualização Arquivados: o mesmo informativo muda para amarelo, ícone de arquivo e texto “Arquivado até [data]”, com contagem regressiva do prazo de 90 dias.
- [x] Restaurar devolve o informativo ao estado normal, sem reiniciar os 30 dias originais.
- [x] O primeiro arquivamento ancora a janela de 90 dias. Restaurar e arquivar novamente não reinicia essa janela.
- [x] A anonimização do conteúdo original continua ancorada em `feedback.received_at + 30 dias`; o prazo do Arquivo não prorroga a retenção do conteúdo original.

### Implementação nesta etapa
- [x] RPCs de arquivar/restaurar preservam `archived_at` e `archive_expires_at` no ciclo de restauração.
- [x] Trigger e constraint permitem manter o histórico do prazo enquanto o feedback está ativo/restaurado.
- [x] Rotina diária pode retirar o item da visualização Arquivados ao vencer 90 dias sem reabrir uma nova janela.
- [x] Interface consolidada em um único informativo responsivo; amarelo e ícone de arquivo somente no estado arquivado.
- [x] Inbox carrega `received_at` real e `archive_expires_at` do estado do Workspace.
- [x] Migration `inbox_archive_retention_anchor_v2` aplicada nos bancos de teste e principal; a constraint e as RPCs foram consultadas após aplicação.
- [ ] Build TypeScript/Vite e deployment Preview READY.
- [ ] Teste autenticado de arquivar, restaurar e arquivar novamente antes dos 90 dias, confirmando que a data permanece idêntica.
- [ ] Testar expiração natural/limpeza aos 90 dias sem usar feedback real como amostra destrutiva.
- [ ] Validação visual mobile/desktop do informativo amarelo e do retorno ao estado normal.

### Próximas correções do módulo
- [ ] Validar o fluxo de arquivamento no Preview com Editor e o caso negativo sem permissão.
- [ ] Validar fluidez e latência da transição após arquivar/restaurar em dispositivo mobile.
- [ ] Revisar a consistência de idioma da análise IA com dados reais gerados em português e outro idioma de Workspace.
- [ ] Confirmar espaçamento, hierarquia e conteúdo dos blocos de análise IA em mobile/desktop.
- [ ] Concluir testes controlados de retenção 30/90 dias e verificar a deduplicação/frequência das notificações de retenção.
- [ ] Preparar o worker de IA no banco principal somente após Vault, endpoint e segredos independentes; não reutilizar credenciais do teste.


## Correções da análise e detalhes do feedback — 10/12/2026

- [x] Contrato visual alinhado ao payload real do analisador: semanticContext agora é exibido com domínio, interpretação, termos contextualizados e confiança.
- [x] Evidências gerais do sentimento passam a ser exibidas quando fornecidas.
- [x] Proteção de renderização: evidências de aspectos do sentimento são opcionais e verificadas com Array.isArray antes de acessar tamanho/conteúdo, evitando quebra do modal em registros legados ou JSON incompleto.
- [x] Removida da interface a seção relatedPatterns: o prompt atual proíbe inferências entre registros e o normalizador não produz esse campo. Não apresentar um bloco sem fonte legítima.
- [x] Texto de confiabilidade atualizado para explicar que blocos detalhados dependem de evidência suficiente, sem afirmar incorretamente que o analisador não fornece intenção/impacto/causa.
- [x] Contrato compartilhado do backend deixa de declarar relatedPatterns, alinhando o tipo ao comportamento real do analisador.
- [x] Executar CI completo: lint, typecheck frontend/API/testes, testes API, políticas de senha, recuperação, Supabase RLS, build e benchmarks Knowledge nos dois bancos — todos aprovados no commit `b2d8246`.
- [x] Validar o Preview autenticado: deployment Vercel `READY` e testes HTTP multi-tenant aprovados no mesmo commit.
- [ ] Validar visualmente a hierarquia do modal em desktop/mobile com sessão autenticada e dados reais; a validação HTTP não substitui essa inspeção visual.

Nota de integridade analítica: causa-raiz e padrões entre feedbacks não serão fabricados para preencher a tela. A ausência de causa-raiz é aceitável quando a evidência de um feedback isolado não sustenta uma hipótese específica; padrões recorrentes exigem análise agregada própria, não o analisador isolado.

### Compatibilidade de tipos após CI — 11/12/2026

- O primeiro CI após a correção apontou um único erro de TypeScript em `tests/api/ai-engine.test.ts`: o teste verifica que `relatedPatterns` seja removido pelo normalizador, mas o tipo havia sido removido integralmente.
- O tipo `AiAnalysisDetails` voltou a aceitar `relatedPatterns` apenas para compatibilidade de payload legado e teste; isso não altera o comportamento do analisador, que continua descartando a propriedade e proibindo inferências entre feedbacks.
- A interface não renderiza `relatedPatterns` sem dados legítimos.
- Próxima validação: executar CI completo no HEAD atualizado e revisar o resultado do teste HTTP de Preview.


### Validação CI e Preview — 11/12/2026

- CI `48681124642` (run 2490): sucesso em todas as etapas, incluindo testes de API, RLS, build e benchmarks dos bancos TEST/PRIMARY.
- Preview HTTP multi-tenant `48681124722` (run 1755): sucesso; deployment `dpl_3GQNC6RvMRVK1KLTDX9jki282T53` está `READY` e vinculado ao commit `b2d8246de7d25deefea2f3b4c45ae5861aa85d64`.
- Não houve deploy em Production nem alteração de dados Supabase nesta etapa.
- A inspeção estática confirmou que `semanticContext` é normalizado pelo backend com domínio/interpretação e confiança limitada entre 0 e 1; o modal agora o apresenta. As evidências de sentimento e aspectos são renderizadas apenas quando arrays válidos estão disponíveis.


## Reconciliação Inteligente de Feedbacks — início da execução (10/12/2026)

### Diagnóstico confirmado no banco de teste `gzxvyfhaxeyurdkqdvwm`
- Banco está `ACTIVE_HEALTHY`; projeto principal também está ativo.
- Amostra: 71 feedbacks, sendo 66 YouTube, 1 Support e 4 fixtures QA. Não misturar fixtures QA/Support na operação de reconstrução YouTube.
- YouTube: 49 registros com schema `clarithmia.feedback.v1` e modelo Gemini; 17 registros com modelo legado `clarithmia-sim-1` e schema nulo.
- 66/66 jobs da fila estão `completed`; 66 sugestões de resposta estão `pending`; 68 respostas estão em `draft`. Não reabrir a fila genérica para reanálise: o worker também gera/atualiza rascunhos e sugestões, mesmo quando a intenção é apenas corrigir análise.
- Resumo está presente em 66/66 feedbacks YouTube.
- 37/66 YouTube sem tópicos; 35/66 sem `analysis_details`; 17/66 sem versão de schema.
- Nos 49 registros Gemini: 30 têm `semanticContext`, 30 têm `intent`, 30 têm `impact`, 15 têm `recommendations`; nenhum tem `rootCause` ou `sentimentAspects`. Ausência de causa-raiz/aspectos não deve ser tratada automaticamente como erro.
- A análise determinística atual (`server/lib/ai.ts`) tem vocabulário de categorias de produto/SaaS. Aplicá-la aos comentários de automobilismo/YouTube poderia inventar ou deixar tópicos genéricos. Não preencher tópicos vazios sem taxonomia compatível com a fonte e evidência textual.
- Consulta exploratória de termos recorrentes no conjunto atual mostrou comentários sobre corridas, servidores/participação e carros, mas a amostra é pequena e concentrada em um único canal; não apresentar isso como tendência geral de usuários ou produto.

### Risco do conector YouTube
- `server/functions/connectors-youtube.ts` aceita um único `pageToken` por chamada, busca uma página (máximo 100 threads), retorna `nextPageToken` e `hasMore`. Não há loop de paginação no handler.
- A coleta usa `order=time`; não há parâmetro explícito de modo histórico/cronologia completa nem cursor persistido para retomada automática.
- O handler inclui as respostas presentes em `thread.replies.comments`, mas comenta que a coleção pode vir truncada. Não há paginação própria de replies via `comments.list`.
- `persistFeedback()` faz upsert com `resolution=merge-duplicates` e inclui campos de análise no payload; reexecutar sync pode substituir análise anterior. Corrigir essa preservação antes de sincronização histórica.
- Estado no banco de teste: duas integrações YouTube; uma está `disconnected` com `last_sync_at` antigo e outra está `pending` sem conta externa. A tabela `integration_secrets` não tem registros. Portanto, o sync não está pronto para execução sem reconectar/autorização.
- `public.sources` está vazia; estado de conexão deve ser obtido de `organization_integrations`, não de uma linha fictícia em `sources`.

### Proteções e decisões para a reconciliação
- [x] Confirmado que a fila atual não é adequada para reanálise seletiva, pois o worker processa Gemini e também produz rascunho/sugestão de resposta.
- [x] Confirmado que a reexecução do conector pode sobrescrever colunas de análise via upsert.
- [x] Separados os registros YouTube dos 5 registros não-YouTube (Support/QA).
- [ ] Criar rotina determinística dedicada, sem chamar Gemini e sem gerar/alterar respostas ou sugestões; atualizar somente campos comprovadamente ausentes.
- [ ] Definir hash de conteúdo e versão da rotina para idempotência e evitar reprocessamento quando texto não mudou.
- [ ] Implementar reconciliação seletiva de IA apenas para registros Gemini incompletos, preservando análises válidas e isolando rascunhos/sugestões.
- [ ] Corrigir persistência do sync para preservar campos de análise existentes em conflito, salvo quando uma nova análise válida com hash/versão de conteúdo for deliberadamente gravada.
- [ ] Adicionar paginação histórica segura: persistir cursor, retomar até `nextPageToken=null`, lidar com rate limits e replies paginadas; não assumir que uma única página recupera o histórico completo.
- [ ] Revalidar reconciliação em lotes pequenos no banco teste e comparar contagens/relacionamentos antes/depois.
- [ ] Reconectar YouTube no ambiente de teste e só então testar sync histórico; manter Production intocada.
- [ ] Sincronizar banco principal apenas após testes aprovados no banco de teste.

**Nenhuma linha foi alterada, nenhum job foi reaberto, nenhum sync foi executado e nenhum feedback foi apagado nesta etapa de diagnóstico.**


## Reconciliação e integridade YouTube — sequência 11/12/2026

### Limpeza aprovada e executada
- [x] Removidos 17 feedbacks YouTube com análise simulada `clarithmia-sim-1`.
- [x] Removidos 5 registros explicitamente QA/fixture (incluindo o fixture Support).
- [x] Exclusão em cascata removeu jobs, sugestões, rascunhos e atividades dependentes.
- [x] Verificação pós-limpeza: banco de teste contém 49 feedbacks YouTube Gemini; banco principal continua sem feedbacks.
- [x] Nenhum dos 49 feedbacks Gemini foi removido.

### Persistência e paginação
- [x] Conector YouTube deixou de chamar o analisador determinístico/simulado durante sync; novos feedbacks são persistidos como pendentes e entram na fila real via trigger de INSERT.
- [x] Adicionada persistência de cursor `youtube_sync_cursor` em `organization_integrations.config`, com retomada automática na próxima execução e opção explícita de reiniciar histórico.
- [x] Sanitização da configuração permite apenas cursor validado, sem aceitar campos secretos arbitrários.
- [x] Gatilho `preserve_feedback_analysis_on_sync` atualizado para preservar análises reais quando um upsert do conector enviar marcador `pending` ou análise simulada.
- [x] Migration `20261211020000_preserve_pending_analysis_on_sync.sql` aplicada nos bancos de teste e principal.
- [x] Migration `20261211030000_inbox_ai_analysis_only_jobs.sql` aplicada nos bancos de teste e principal; adiciona `job_mode` (`full` / `analysis_only`).
- [x] Worker Inbox agora conclui jobs `analysis_only` sem gerar/alterar rascunhos ou sugestões.
- [ ] Validar CI completo e Preview no commit mais recente antes de ativar reprocessamento seletivo.
- [ ] Reprocessar apenas os 21 registros Gemini com tópicos/detalhes ausentes, em modo `analysis_only`, lotes pequenos; preservar os 28 registros já completos.
- [ ] Reconectar a integração YouTube do workspace de teste; token atual expirado/desconectado e não há segredo de acesso disponível.
- [ ] Retomar paginação histórica depois da reconexão; confirmar `hasMore=false`, cursor removido e histórico finalizado.
- [ ] Paginar replies individualmente com `comments.list` quando a resposta de uma thread estiver truncada; ainda não implementado.
- [ ] Após teste de integração e CI aprovados, sincronizar mudanças de dados/funcionalidade no banco principal sem ativar worker nem cron de IA no principal.

### Observações de segurança
- A paginação adicionada persiste um cursor por integração e avança uma página por chamada. Não executa loop longo dentro de uma única Function.
- A sincronização atual não deve ser executada enquanto a integração estiver desconectada.
- O modo `analysis_only` não altera respostas nem sugestões; jobs `full` existentes mantêm comportamento anterior.
- A migration Supabase Preview pode sinalizar divergência de histórico de migrations já existente; conferir o erro específico antes de tratá-lo como falha de schema.
- Nenhum deploy Production foi solicitado ou realizado nesta sequência.


## Atualização profunda do Inbox e IA — 11/12/2026

O escopo aprovado de triagem local, cache por organização, robustez do worker/Gemini, separação de análise e resposta, elegibilidade por plano/urgência, IA especializada Business, economia mensurável e validação controlada foi consolidado em [`INBOX_AI_DEEP_UPGRADE_ROADMAP.md`](./INBOX_AI_DEEP_UPGRADE_ROADMAP.md). O documento contém requisitos, testes, dependências, decisões pendentes e fases de execução. Seu registro não significa que a implementação já ocorreu.


## Checkpoint de refinamento completo — 12/12/2026

### Validação automatizada do Inbox
- [x] Commit `31269eb174373f37ed3d583a7a5b5a383eb30c6e`: CI principal aprovado.
- [x] Regressão do motor de IA aprovada.
- [x] Preview HTTP multi-tenant aprovado no mesmo commit.
- [x] Catálogo de categorias consultado separadamente da página atual e com escopo por organização.
- [x] Filtros server-side de pesquisa, fonte, sentimento, urgência, categoria, intenção, período, status, equipe e ações presentes no endpoint.
- [x] Teste de interseção status/equipe por organização adicionado.

### Lacunas funcionais identificadas na revisão de Fase 6
- [ ] Notas internas por feedback: o banco já possui `inbox_internal_comments` e trigger de atividade, mas `FeedbackDetailModal.tsx` ainda não oferece leitura/criação dessas notas.
- [ ] Timeline/histórico unificado no detalhe: eventos são registrados em `inbox_activity` e `inbox_ticket_activity`, mas o detalhe não carrega nem apresenta essa trilha.
- [ ] Ações em lote: a lista não possui seleção múltipla nem operação em lote.
- [ ] Atalhos de produtividade: não há conjunto de atalhos de teclado do Inbox; atualmente há somente navegação/fechamento por teclado do modal e menus.
- [ ] Paginação combinada com filtros e contagem: revisar e testar a UX de carregar mais, especialmente quando o usuário muda filtros durante requisições concorrentes.
- [ ] Verificação visual autenticada em larguras mobile e desktop permanece necessária; testes de build/HTTP não substituem inspeção visual.

### Limite operacional das respostas
- O fluxo atual permite revisar e salvar rascunhos manuais ou usar sugestão de IA, mas não envia mensagens para a fonte externa. A interface informa que salvar rascunho não envia mensagem. Não apresentar essa capacidade como envio/aprovação integrada.

### Decisão deste checkpoint
- A aprovação do CI e do Preview confirma a integridade do commit acima, mas **não conclui a Fase 6**. As lacunas listadas precisam ser implementadas e testadas antes da liberação.
- Nenhuma migration, alteração de banco, sincronização Production ou mudança na Vercel operacional foi realizada neste checkpoint.
