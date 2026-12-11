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

## Validação atual — atualização 11/12/2026

- HEAD da branch no momento desta atualização: `34fc268cf74ecb007ba6275b9c7ead55352f44be`.
- Novo teste de integração do worker: `tests/api/inbox-worker.integration.test.ts`, executando o handler real com Supabase REST e Gemini simulados. Cobre retry da geração de resposta reutilizando análise persistida, preservação de rascunho editado, modo `analysis_only` e falha de análise.
- GitHub Actions CI do commit `34fc268`: **success** (run `48861562645`). Passaram lint, typecheck frontend/API/testes, suíte API (incluindo o novo teste do worker), testes de senha e recuperação, RLS integration tests, build e benchmark de paridade Knowledge TEST/PRIMARY.
- O teste de integração usa respostas HTTP simuladas; não chama Gemini real e não grava dados de feedback no Supabase.
- Vercel Preview do commit `34fc268`: **READY**, URL `https://clarithm-qcmsiir8j-clarithm-ia.vercel.app`. Build concluiu; permanece aviso de chunk frontend acima de 500 kB e aviso de dependência ESLint deprecated durante instalação.
- GitHub Actions Preview multi-tenant HTTP run `48861562746`: ainda em execução na última consulta; a etapa de validação da implantação passou, mas os testes HTTP autenticados ainda não tinham conclusão.
- Nenhuma migration foi aplicada nesta continuação; banco TEST e principal não foram alterados. O workflow fez benchmark somente de leitura e confirmou paridade de Knowledge.
- Nenhuma função serverless adicional foi criada; não houve alteração no limite de 12 funções.
- Nenhuma resposta é enviada automaticamente.

## Pendências para declarar Fase 1A concluída

- Testar recuperação real de lease expirado e reaquisição de job, incluindo tentativa máxima/estado terminal.
- Testar concorrência/duplicidade de claim com dois workers e garantir que um job não seja processado simultaneamente.
- Testar corrida entre leitura do rascunho e edição humana concorrente antes da persistência; a proteção atual cobre rascunhos já existentes na leitura, mas não prova essa janela concorrente.
- Completar o teste autenticado multi-tenant de Preview (workflow `48861562746`).
- Não há ainda teste ponta a ponta com dados de tenant persistidos para todos esses cenários; o novo teste usa mocks determinísticos.

**Decisão:** os testes unitários e de worker já passam no CI e a implantação Preview está pronta. A Fase 1A está significativamente validada, mas **não deve ser marcada como concluída nem liberar a Fase 2** até fechar os cenários de lease/concorrência/edição simultânea e confirmar o workflow HTTP Preview. Nenhum teste pago/real de Gemini é necessário para fechar estes pontos.
