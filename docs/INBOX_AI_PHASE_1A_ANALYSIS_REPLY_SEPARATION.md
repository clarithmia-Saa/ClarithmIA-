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
