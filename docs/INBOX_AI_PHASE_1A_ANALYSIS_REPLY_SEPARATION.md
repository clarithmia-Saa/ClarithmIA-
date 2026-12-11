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

## Validação atual

- HEAD atual da branch `test/vercel-multitenant`: `ca06755abc340d57b461fd1766d038ac5854ec31`.
- GitHub Actions CI do commit `ca06755`: **success** (run `48859850313`). `npm run typecheck:tests`, `npm run test:api` e build concluíram com sucesso.
- Suíte API: **336/336**; senha: **21/21**; recuperação: **29/29**. Suíte security/RLS: **4 aprovados, 21 ignorados, 0 falhas**; não interpretar como cobertura integral de RLS.
- Preview Vercel do HEAD `ca06755`: `READY`, URL `https://clarithm-843bkd06v-clarithm-ia.vercel.app`.
- GitHub Actions Preview multi-tenant HTTP tests: **success** (run `48859850226`), com **19 aprovados, 2 ignorados e 0 falhas**. Os ignorados exigem registros Gemini persistidos nas organizações isoladas; os demais testes autenticados de isolamento tenant, Reports, Sources, Integrations e AI artifacts passaram.
- Build Vite concluiu com aviso de chunk frontend acima de 500 kB; lint com 0 erros e 21 warnings.
- Migration da Fase 1A permanece aplicada somente no banco TEST; banco principal não foi alterado.
- Não foi executado teste ponta a ponta do worker Inbox com falhas reais do provedor, timeout, lease/duplicidade, edição concorrente de rascunho e retry. Os testes novos cobrem as regras unitárias de transição, não o worker inteiro.

## Próximas ações

1. Criar testes determinísticos de integração do worker para retry de resposta sem repetir análise, falha de persistência, timeout/lease, duplicidade e preservação concorrente de rascunho.
2. Executar os cenários no banco TEST com tenants dedicados e mocks do provedor; não tocar no banco principal nem consumir provedor pago sem autorização específica.
3. Só então declarar a Fase 1A formalmente concluída e avançar para triagem/limiter conforme roadmap.
