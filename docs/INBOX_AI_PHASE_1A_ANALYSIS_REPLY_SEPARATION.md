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
- Os testes focados de regras passaram, mas não substituem a suíte integral nem os testes de integração do worker.
- A janela entre a conclusão do provedor e a persistência da análise permanece: se a gravação falhar, a análise pode ser chamada novamente.
- Elegibilidade Free/Pro/Business, limiter Gemini, cache e triagem continuam fora deste checkpoint.

## Segurança e isolamento

- A consulta do feedback continua filtrando por `id` e `organization_id`.
- Nenhum estado é consultado de outra organização.
- Nenhum dado do feedback foi modificado durante a implementação.
- Nenhuma migration foi necessária: a análise usa colunas existentes.
- Nenhum segredo, cron ou banco principal foi alterado.
- Nenhuma resposta é enviada automaticamente.

## Validação atual

- O CI anterior do commit `0507aa8b7551fec52d411975f9566e435bef4e41` passou nas verificações gerais descritas no checkpoint da conversa.
- As alterações novas estão nos commits `23a3e8352135757321357264b45a2b7dc53269f9`, `04c0e4ccbff3404f596bf079c13327720d4ff63f` e `5f8093ac76e50df686ed11abb405c429c845338f`.
- O Preview do commit `2592a039195e0fe399af190c9f9c2eeb6f7520f3` concluiu em `READY` (`https://clarithm-f0ij0djaa-clarithm-ia.vercel.app`). O build executou com sucesso `npm run typecheck`, `npm run typecheck:api` e `vite build`.
- Os dois arquivos de teste focados (`inbox-analysis.test.ts` e `inbox-stage-state.test.ts`) foram executados em Node 22.16 com type stripping: **10 testes passaram, 0 falharam, 0 ignorados**. Para esta execução isolada, os arquivos de teste e helpers foram obtidos do HEAD do GitHub e executados numa pasta temporária; não equivale à execução integral de `npm run test:api`.
- `npm run typecheck:tests` e a suíte completa `npm run test:api` não foram executados neste ambiente. O clone local não foi possível por indisponibilidade de resolução de `github.com`; não afirmar que essas verificações passaram.
- A migration permanece aplicada somente no banco TEST; nenhuma alteração foi feita no principal.
- A execução dos novos testes unitários e `typecheck:tests` ainda depende da conclusão da validação automatizada; não declarar testes aprovados.
- Testes de integração do worker com feedback real ainda não foram executados.

## Próximas ações

1. Executar `npm run test:api` e `npm run typecheck:tests` em ambiente com dependências e acesso ao repositório.
2. Criar testes de integração do worker para retries independentes, timeout, rascunho existente/editado e isolamento multi-tenant.
3. Validar comportamento controlado no banco TEST, sem tocar no banco principal nem consumir provedor pago sem autorização específica.
4. Só então declarar a Fase 1A concluída e avançar para triagem/limiter conforme roadmap.
