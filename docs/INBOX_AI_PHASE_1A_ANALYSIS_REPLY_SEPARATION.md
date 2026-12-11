# Fase 1A — Separação entre análise e resposta

**Data:** 11/12/2026  
**Branch:** `test/vercel-multitenant`  
**Escopo:** separar os estados persistentes de análise e resposta, reutilizar análises válidas em retries e preservar rascunhos existentes.

## Alterações implementadas

### 1. Restauração de análise persistida

Novo helper `server/lib/inbox-analysis.ts`:
- Restaura a análise a partir dos campos já persistidos em `public.feedback`.
- Aceita somente a versão de schema atual `clarithmia.feedback.v1`.
- Valida campos obrigatórios, enums, arrays e valores numéricos finitos.
- Rejeita dados parciais, inválidos ou de versão antiga para que o worker faça nova análise com segurança.
- Reconstrói `inboxLevel` a partir da urgência persistida.

### 2. Worker reutiliza a análise

Em `server/functions/inbox-process.ts`:
- A leitura do feedback agora inclui os campos de análise já persistidos.
- O worker tenta restaurar uma análise completa antes de chamar `analyzeFeedbackWithAI`.
- Se a análise atual for válida, ela é reutilizada e registrada no log `inbox.ai.analysis_reused`.
- Se não houver análise válida, o fluxo anterior analisa e persiste normalmente.
- `analysis_only` continua concluindo sem criar ou atualizar respostas/sugestões.
- Nenhuma rota ou função serverless adicional foi criada.

### 3. Testes unitários

Novo `tests/api/inbox-analysis.test.ts` cobre:
- Restauração de análise completa.
- Rejeição de versão antiga.
- Rejeição de campos incompletos ou inválidos.

## Atualização do checkpoint — estados independentes e rascunhos

Implementado posteriormente na mesma Fase 1A:
- Migration `20261211120000_inbox_ai_independent_stage_states.sql` adiciona `feedback.analysis_status` e `feedback.reply_status`, com constraints para estados válidos e backfill dos registros existentes.
- Migration aplicada no banco TEST `gzxvyfhaxeyurdkqdvwm`; leitura posterior confirmou as duas colunas como `NOT NULL`.
- O worker grava `analysis_status` e `reply_status` separadamente. Falha na etapa de resposta mantém análise concluída e marca apenas a etapa de resposta como retryable/terminal.
- `analysis_only` não altera o estado da resposta.
- O worker consulta rascunho AI existente antes de gerar uma nova resposta. Se encontrar um rascunho, reutiliza seu conteúdo e não o sobrescreve, preservando edições humanas.
- A etapa de resposta grava `draft_available` após persistir o rascunho e a sugestão. Isso não significa envio: nenhuma resposta é enviada automaticamente.
- Isolamento continua filtrando feedback por `id` + `organization_id` e rascunhos/sugestões por `organization_id` + `feedback_id`.

## Testes adicionais criados nesta continuação

- Novo `server/lib/inbox-stage-state.ts` centraliza as transições de falha entre análise e resposta e a decisão de reutilizar rascunho existente.
- `server/functions/inbox-process.ts` passou a consumir essas regras testáveis, sem alterar o contrato HTTP nem criar função serverless.
- Novo `tests/api/inbox-stage-state.test.ts` cobre falha retryable/terminal da análise e resposta, preservação de análise concluída, isolamento de `analysis_only` e reutilização de rascunho existente.
- Esses testes são unitários das regras de decisão; não substituem testes de integração que executem o worker completo.

## Limites ainda pendentes

- Ainda não há testes automatizados de integração do worker cobrindo timeout real, duplicidade/concorrência, edição humana concorrente e isolamento multi-tenant ponta a ponta.
- A suíte integral `npm run test:api` foi executada pelo GitHub Actions no commit `ca06755`: **336 passaram, 0 falharam, 0 ignorados**. Os testes `restorePersistedAnalysis`, `Inbox AI stage failure transitions` e `Inbox AI draft reuse` aparecem aprovados no log.
- `npm run typecheck:tests` passou no mesmo workflow.
- Testes de senha: 21 passaram; testes de recuperação: 29 passaram.
- A suíte `tests/security/*.test.ts` concluiu com 4 aprovados, 0 falhas e 21 ignorados. Portanto, essa etapa não comprova todos os cenários de segurança/RLS.
- Lint concluiu com 0 erros e 21 warnings preexistentes/fora deste escopo.
- A janela entre a conclusão do provedor e a persistência da análise permanece: se a gravação falhar, a análise pode ser chamada novamente.
- Elegibilidade Free/Pro/Business, limiter Gemini, cache e triagem continuam fora deste checkpoint.

## Segurança e isolamento

- A consulta do feedback continua filtrando por `id` e `organization_id`.
- Nenhum estado é consultado de outra organização.
- Nenhum dado do feedback foi modificado durante a implementação.
- Nenhuma migration foi necessária: a análise usa colunas existentes.
- Nenhum segredo, cron ou banco principal foi alterado.
- Nenhuma resposta é enviada automaticamente.

## Validação atual — atualização final 11/12/2026

- HEAD de código da branch antes deste commit documental: `954b359ab88cdb70507beb1a59f6e78d1b5f7393`.
- Teste de integração do worker: `tests/api/inbox-worker.integration.test.ts`, executa o handler real com Supabase REST e Gemini simulados. Cobre retry da geração de resposta reutilizando análise persistida, preservação de rascunho editado, modo `analysis_only` e falha de análise.
- CI GitHub Actions do commit `954b359`: **success** (run `48862032152`). Passaram lint, typecheck frontend/API/testes, suíte API (incluindo o worker), testes de senha e recuperação, integração RLS, build e benchmark de paridade Knowledge entre TEST e PRIMARY.
- Preview Vercel do commit `954b359`: **READY**, URL `https://clarithm-kp0vji76f-clarithm-ia.vercel.app`.
- Preview multi-tenant HTTP do commit `954b359`: **success** (run `48862032378`), 19 aprovados, 2 ignorados, 0 falhas. Os dois ignorados dependem de feedbacks Gemini persistidos nas organizações isoladas; os demais testes autenticados de tenant, Sources, Integrations, Reports, AI artifacts e Gemini com entrada sintética passaram.
- Corrigida uma asserção do teste de Chat: o modelo já dizia que o texto “não pôde ser verificado”, mas a regex não aceitava essa formulação. O teste agora aceita equivalentes explícitos, sem remover a exigência de disclosure.
- Teste transacional adicional no Supabase TEST: criou feedback/job sintéticos, confirmou claim inicial, que um job com lease ativo não é reivindicado novamente, expiração do lease recuperável, retries e terminalização na quinta tentativa. A rotina `fail_inbox_ai_job` voltou a job para pending e limpou os campos de lock. O teste foi executado no projeto TEST e os dois registros sintéticos foram removidos; consulta posterior confirmou zero registros remanescentes.
- Esse teste SQL confirma a recuperação sequencial de lease e o limite de tentativas; **não é um teste de duas sessões concorrentes simultâneas**, nem prova concorrência de escrita no rascunho.
- Nenhuma migration foi aplicada nesta continuação. Nenhum feedback legítimo foi alterado. O banco principal não foi modificado.
- Nenhuma função serverless adicional foi criada. Nenhuma resposta foi enviada automaticamente. Os testes do worker usam mocks e não chamam Gemini pago; os testes HTTP existentes incluem chamadas Gemini com texto sintético e passaram.
- Avisos não bloqueantes: chunk frontend acima de 500 kB; instalação reporta versão ESLint deprecated. Não foi alterado neste escopo.

## Pendências para declarar Fase 1A concluída

- Teste concorrente de duas sessões/workers para provar o comportamento de `FOR UPDATE SKIP LOCKED` sob disputa real.
- Teste da corrida entre leitura do rascunho e edição humana concorrente antes da persistência. A proteção atual preserva rascunho existente no momento da leitura, mas não prova essa janela.
- Teste de falha exatamente após análise do provedor e antes de persistir a análise, para quantificar/fechar a janela de chamada duplicada.
- Teste multi-tenant ponta a ponta específico do worker Inbox, com jobs/feedbacks persistidos em tenants distintos. A suíte Preview existente comprova outros recursos multi-tenant, mas não exercita esse worker.
- Nenhuma dessas lacunas deve ser disfarçada como coberta pelos testes unitários ou pelo teste SQL sequencial.

**Decisão:** o worker, as transições de estado, retries, reutilização de análise, preservação de rascunho existente, recuperação sequencial de lease e validações gerais CI/Preview passaram. Ainda assim, **Fase 1A não está formalmente concluída e Fase 2 não está liberada** até fechar concorrência de claim, corrida de edição humana e persistência após chamada do provedor. O próximo trabalho deve ser somente esses cenários, com testes determinísticos, sem chamadas pagas desnecessárias.

## Atualização — concorrência e idempotência de rascunhos (11/12/2026)

- Migration `20261211200500_inbox_ai_reply_draft_idempotency.sql` adiciona no TEST o índice único parcial `inbox_replies_one_ai_draft_per_feedback_uidx`, garantindo no banco no máximo um rascunho `ai_recommended/draft` por organização + feedback. Antes da migration foi verificado que não havia duplicatas existentes.
- O worker agora trata conflito de inserção: relê o rascunho vencedor e o reutiliza na sugestão, sem sobrescrever texto humano. A restrição do banco é a autoridade final em disputas entre workers.
- Teste real no Supabase TEST criou um feedback/job sintético e chamou duas reivindicações em paralelo. Apenas uma chamada retornou o job; a segunda retornou vazio, confirmando a proteção `FOR UPDATE SKIP LOCKED`. O feedback/job sintético foi apagado e a consulta posterior confirmou zero registros residuais.
- Foram adicionados testes de integração com Supabase/Gemini simulados para: corrida de inserção de rascunho e reutilização do vencedor humano; falha ambígua após persistência da análise seguida de retry; e escopo da leitura do feedback pelo tenant do job.
- Esses novos testes estão no commit `11b180d5fbc410075d0f201fcc10f306e925e26d`. A execução de CI desse commit ainda não estava disponível no momento desta atualização; o Preview Vercel correspondente estava em BUILDING. Não considerar o conjunto validado até CI e Preview finalizarem.

### Semântica de falha entre provedor e persistência

A persistência de análise usa o próprio registro do feedback e é recuperada em retry quando a gravação foi confirmada no banco, mesmo que a resposta HTTP tenha falhado de forma ambígua. Entretanto, se o provedor concluir a geração e a análise não chegar a ser persistida, o worker não tem como provar que a chamada externa foi concluída. Sem chave de idempotência suportada pelo provedor ou armazenamento intermediário durável antes da chamada, a semântica externa permanece **at-least-once**: uma chamada de análise pode se repetir nesse intervalo. Não declarar exactly-once para chamadas Gemini. O teste cobre o caso em que o banco persistiu a análise, mas a resposta de persistência falhou.

### Limites da concorrência comprovada

O teste em duas chamadas concorrentes ao RPC foi executado através de duas invocações independentes do SQL tool e confirmou que o mesmo job não foi reivindicado duas vezes. É uma validação real no banco TEST, mas não é um benchmark de carga nem uma disputa de centenas de workers. A garantia primária permanece o bloqueio transacional `FOR UPDATE SKIP LOCKED` da função de claim.

### Estado dos gates

- Claim concorrente do mesmo job: validado no banco TEST.
- Duplicidade de rascunho: protegida por índice único parcial; teste de conflito no worker adicionado.
- Corrida de edição humana: rascunho já existente é preservado; se uma inserção concorrente vencer, seu conteúdo é relido e reutilizado. O teste usa conflito simulado, não dois processos HTTP completos disputando simultaneamente.
- Persistência de análise com resposta HTTP ambígua: teste adicionado; depende do CI para aprovação.
- Isolamento do worker: consulta filtra `feedback.id` e `organization_id`; teste específico adicionado.
- O banco principal/Production não foi alterado. Nenhuma nova função serverless foi criada. Nenhuma resposta é enviada automaticamente.

**Decisão provisória:** as correções estruturais e o teste concorrente de claim estão implementados, mas a Fase 1A só pode ser declarada concluída depois de CI e Preview do commit `11b180d` aprovarem. Mesmo após isso, chamadas externas Gemini continuam com semântica at-least-once no intervalo não persistido, limitação documentada e não ocultada.


## Verificação final do reparo de persistência ambígua — 11/12/2026

- Commit validado: `52626fd3a82891a697ac46b2f5a3e153d660b40d`.
- Causa da falha anterior: o mock do teste de recuperação não tratava o PATCH final de conclusão em `inbox_ai_jobs`; a exceção do mock era convertida em erro de rede, embora a análise persistida tivesse sido corretamente reutilizada.
- Correção: adicionar resposta explícita `204` ao PATCH de `/rest/v1/inbox_ai_jobs` no cenário de recuperação. Nenhuma asserção foi removida ou relaxada.
- GitHub Actions CI run `48868138833`: **success**. Suíte API: 343 testes, 343 aprovados, 0 falhas. Lint, typechecks, testes de senha/recuperação, RLS, build e benchmarks de Knowledge também concluíram com sucesso.
- Vercel Preview run `48868138941`: **success**. Deployment READY verificado para o commit exato; testes HTTP multi-tenant autenticados passaram.
- Limites dos testes de segurança: a suíte RLS reportou 4 aprovados, 0 falhas e 21 ignorados; os ignorados não devem ser tratados como cobertura aprovada.
- Nenhuma migration adicional foi aplicada; banco principal não foi alterado; nenhuma função serverless adicional foi criada; nenhuma resposta automática foi habilitada.

**Decisão:** o defeito que bloqueava CI foi corrigido e os gates CI/Preview deste commit estão aprovados. Isso não fecha automaticamente as lacunas técnicas já registradas acima: disputa simultânea real de workers, edição humana concorrente na janela leitura/gravação e teste worker multi-tenant ponta a ponta ainda precisam de cobertura específica antes de declarar a Fase 1A integralmente concluída. A Fase 2 permanece bloqueada até fechar essas lacunas ou aprovar formalmente sua aceitação como riscos conhecidos.


## Fechamento adicional de concorrência e sincronização — 11/12/2026

- Commits de implementação na branch `test/vercel-multitenant`: migração de sincronização `dcca8b4`, ajuste de serialização `9dbc9e9`, migração complementar com advisory lock `ae9ef9c`, índice único parcial para sugestões pendentes `edf7252`, recuperação de conflito no worker `74a8d17`, teste simultâneo dos workers `02efec3`.
- No Supabase TEST foram aplicadas as migrações `20261211233000_inbox_ai_draft_suggestion_consistency.sql`, `20261211234500_inbox_ai_draft_suggestion_advisory_lock.sql` e `20261211235500_inbox_ai_pending_reply_suggestion_idempotency.sql`. O banco principal não foi tocado.
- As sugestões de resposta pendentes agora são sincronizadas com o rascunho AI autoritativo em inserção/atualização e quando um rascunho editado é salvo. O advisory lock é compartilhado pelas duas rotas, por organização + feedback.
- O índice único parcial `inbox_ai_suggestions_one_pending_reply_per_feedback_uidx` impede duplicatas pendentes; o worker relê a sugestão vencedora após conflito de inserção e a atualiza com o rascunho autoritativo.
- Teste transacional no TEST: inserir sugestão com conteúdo obsoleto resultou no texto/modelo do rascunho; editar o rascunho sincronizou a sugestão; uma segunda organização permaneceu inalterada. Teste concorrente de duas chamadas independentes para inserir sugestão pendente resultou em uma inserção aceita e uma rejeitada pela restrição única; contagem final = 1. Dados sintéticos removidos e verificação final = zero.
- Teste de worker concorrente `serializes concurrent workers and reuses one authoritative draft and pending suggestion`: aprovado no CI.
- CI run `48871344682`: **success**; API 344/344, zero falhas; typechecks, lint, build, testes de senha/recuperação, RLS e benchmarks Knowledge concluídos. A suíte RLS teve 4 aprovados, 0 falhas e 21 ignorados.
- Preview run `48871344734`: no momento desta anotação ainda estava verificando deployment READY e HTTP multi-tenant; não declarar Preview aprovado até o resultado final.
- Limite: a corrida concorrente de sugestões foi exercitada com duas invocações SQL independentes; a corrida de workers é simulada no teste de integração com barreiras determinísticas, não duas requisições HTTP independentes executadas contra um Supabase real. Não alegar benchmark de carga.
- Nenhuma função serverless nova, serviço pago, alteração de billing ou auto-send. Nenhum registro legítimo foi modificado.

**Estado:** correção de edição humana, idempotência de sugestão, concorrência simulada do worker e isolamento de tenant validados no TEST/CI. Fase 1A aguarda o gate final do Preview e a revisão final do conjunto; Fase 2 continua bloqueada até aprovação explícita de todos os gates.


## Retificação do gate Preview — 11/12/2026

- CI do commit de código `02efec32fdae8739382a2f9d7f5892f86b49ff92` (run `48871344682`): **success**, API 344/344.
- A execução Preview `48871344734` permaneceu em `in_progress`, parada na etapa de resolução do deployment READY; as etapas de credenciais e testes HTTP multi-tenant não começaram.
- Consulta direta ao Vercel para o commit exato `02efec32fdae8739382a2f9d7f5892f86b49ff92` retornou que não há projeto Vercel vinculado ao repositório/commit. Portanto, **não existe evidência de Preview aprovado para este checkpoint**. O Preview aprovado no commit anterior `52626fd` não valida este novo código.
- O commit posterior `bcba669f01fbbd7485b0143d9d7aaeaf5870e4e0` registra apenas documentação; não altera o código nem resolve o vínculo Vercel.

**Decisão atualizada:** CI aprovado; Preview não verificável por ausência de projeto Vercel vinculado. Não declarar a Fase 1A concluída nem avançar para a Fase 2 até restaurar/verificar o vínculo e executar os testes HTTP no deployment exato.


## Verificação de sincronização com Production — 11/12/2026

- Rechecado o commit de código `02efec32fdae8739382a2f9d7f5892f86b49ff92`: GitHub Actions CI `48871344682` = **success**; API 344/344.
- O Preview `48871344734` segue `in_progress`, sem conclusão. O status combinado do commit informa Vercel = **failure**, com destino `https://vercel.com/clarithm-ia?upgradeToPro=build-rate-limit`. Isso indica bloqueio de build rate limit/plano na Vercel; não promover plano pago nem considerar Preview aprovado.
- Supabase TEST `gzxvyfhaxeyurdkqdvwm` está ACTIVE_HEALTHY e lista as três migrations Inbox de concorrência aplicadas: `20261211203239`, `20261211203635`, `20261211203957`.
- O projeto Production identificado é `tawvmtfqvcniaoqovpzq`; **não foi consultado nem alterado** nesta verificação. A lista de migrations de Production permanece deliberadamente não verificada.
- Documentos de roadmap e fase foram relidos; não há evidência nova que libere promoção.

**Decisão:** não sincronizar com Production agora. Critérios obrigatórios antes da sincronização: (1) Vercel Preview/implantação de validação executável sem comprar plano, para o commit exato, com deployment READY e HTTP multi-tenant aprovado; (2) CI verde no mesmo SHA de código; (3) revisão da sequência e conteúdo das migrations, checagem de compatibilidade e plano de rollback; (4) autorização específica para aplicar as migrations no projeto Production. A migração deve ser feita em janela controlada, em ordem, e verificada após cada aplicação. Até lá, manter TEST como único banco alterado.


## Política operacional atualizada: GitHub Actions como gate único — 11/12/2026

Por decisão do projeto, Vercel/Preview deixa de fazer parte do fluxo operacional de validação e não bloqueia mais avanço ou sincronização. A validação contínua passa a ser feita pelo GitHub Actions.

Critério de aprovação: workflow CI concluído com sucesso no SHA exato do código candidato, incluindo lint, typechecks, API tests, password/recovery, RLS integration tests contra Supabase TEST e build. Mudanças somente documentais podem não exigir nova execução de CI quando não alteram código/workflows; mudanças de código, migrations ou workflow exigem CI no novo SHA.

Estado desta fase: commit de código `02efec32fdae8739382a2f9d7f5892f86b49ff92`, CI run `48871344682` = success (344/344 testes API; demais jobs/etapas reportados como aprovados). A retificação documental posterior não alterou código. Com a remoção do Preview como gate, **a Fase 1A pode avançar para encerramento e revisão de promoção**.

A aprovação de CI não aplica migrations ao banco principal automaticamente. Antes da promoção: comparar migrations TEST/PRIMARY, conferir pré-condições/dados e compatibilidade, confirmar backup/rollback e aplicar as migrations em ordem, somente após autorização explícita para Production. Até então, somente TEST é ambiente de escrita.
