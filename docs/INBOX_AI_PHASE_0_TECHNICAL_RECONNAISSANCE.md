# Fase 0 — Reconhecimento técnico do Inbox e da IA

**Data:** 11/12/2026  
**Branch:** `test/vercel-multitenant`  
**HEAD verificado:** `e6bbe5a3de2ac621d49e4ca089659cd2969b2e71`  
**Repositório:** `clarithmia-Saa/ClarithmIA-`  
**Banco consultado:** Supabase TEST `gzxvyfhaxeyurdkqdvwm`  
**Escopo:** leitura de código, schema, políticas, jobs, cron e estado operacional. Nenhuma alteração de código, dados, migration, segredo, cron ou deploy foi realizada nesta fase.

## 1. Resultado executivo

O Inbox já possui uma base funcional importante: fila durável por organização, unicidade por feedback, worker centralizado, lease de quatro minutos, retentativas limitadas, modo `analysis_only`, persistência de análise e rascunhos sem envio automático.

O reconhecimento também confirmou quatro lacunas prioritárias antes de ampliar funcionalidades:

1. **Gemini não está coberto pelo limiter compartilhado atual.** O lease implementado em `ai-engine.ts` é específico de Groq; a rota de produção seleciona Gemini.
2. **A geração de resposta acontece antes da consulta de rascunho existente.** O worker pode consumir uma chamada de geração desnecessária e depois sobrescrever o rascunho já existente.
3. **Falha ao gerar a resposta reabre o processamento completo.** A análise é persistida antes da geração, mas o catch único falha o job inteiro; no retry, a análise é executada novamente.
4. **A matriz comercial Free/Pro/Business ainda não está aplicada no worker.** Jobs `full` chamam `generateInboxReply` sem verificar plano, urgência ou necessidade de resposta no backend.

A triagem determinística de baixo sinal e o cache versionado por organização também não aparecem no fluxo de processamento revisado. Devem ser implementados somente depois de estabilizar os pontos anteriores.

## 2. Fluxo técnico atual

1. Inserção em `public.feedback`.
2. Trigger `feedback_enqueue_inbox_ai` chama `enqueue_inbox_ai_job()`.
3. A função insere em `inbox_ai_jobs`, com unicidade em `(organization_id, feedback_id)`; duplicatas não criam novo job.
4. Cron do Supabase TEST chama a API centralizada `/api/inbox/process` a cada minuto, usando segredos do Vault.
5. O worker valida `INBOX_WORKER_SECRET`, reivindica **um job por execução** e carrega o feedback restringindo simultaneamente `id` e `organization_id`.
6. Lê o idioma do Workspace, executa `analyzeFeedbackWithAI` e persiste sentimento, categoria, tópicos, urgência, confiança, resumo, modelo, versão e detalhes.
7. Para `analysis_only`, conclui o job sem tocar em respostas ou sugestões.
8. Para `full`, gera uma resposta, depois consulta um rascunho existente; cria/atualiza `inbox_replies` e cria/atualiza `inbox_ai_suggestions`.
9. Marca o job como concluído. Falhas passam por `fail_inbox_ai_job` e podem ser retomadas.

### Controles já existentes

- Índice único por organização e feedback na fila.
- `FOR UPDATE SKIP LOCKED` na reivindicação.
- Lease do job de quatro minutos.
- Até cinco tentativas, com backoff exponencial limitado a 30 minutos.
- Lote do worker limitado a um job, embora a função SQL aceite limite maior.
- Restrição explícita de `job_mode`: `full` ou `analysis_only`.
- Nenhum envio automático: a resposta gerada é armazenada como rascunho.

## 3. Provedor de IA e concorrência

- Em produção, `providerOrder()` seleciona Gemini exclusivamente.
- Modelo padrão configurado no código: `gemini-3.5-flash-lite` (pode ser substituído por `GEMINI_MODEL`).
- Gemini recebe timeout limitado pelo prazo da execução.
- HTTP 503 tem uma repetição curta no próprio cliente; HTTP 429 retorna erro transitório para o retry do job.
- O limiter compartilhado existente usa `try_acquire_ai_provider_lease` e `release_ai_provider_lease`, mas sua aquisição está no ramo Groq. O caminho Gemini não adquire esse lease.
- Portanto, os limites globais e por organização definidos para Groq não protegem o provedor de produção Gemini. A proteção de Gemini é uma pendência real da Fase 1.

## 4. Lacunas e riscos confirmados no código

### P0 — Separação de análise e resposta

O worker persiste a análise antes de gerar a resposta, mas usa um único bloco `try/catch` e um único status de job. Se a geração da resposta falhar, o job é reagendado e a análise pode ser chamada novamente no retry.

**Correção planejada:** persistir estados independentes de análise e resposta, com idempotência por etapa. Um retry da resposta deve reutilizar uma análise válida e compatível, sem chamar o analisador novamente.

### P0 — Consulta do rascunho antes da geração

Atualmente `generateInboxReply()` é chamado antes da consulta a `inbox_replies` por rascunho `ai_recommended`.

**Correção planejada:** consultar e validar o rascunho primeiro; só gerar quando não houver rascunho válido e quando as regras comerciais/contextuais permitirem. Definir também quando um rascunho antigo pode ser atualizado, preservando revisão humana e histórico.

### P0 — Elegibilidade comercial no backend

O worker não consulta `organization_subscriptions` nem valida urgência/plano antes de chamar `generateInboxReply()`.

**Correção planejada:** resolver o plano efetivo no backend e aplicar a matriz aprovada:
- Free: baixa e média.
- Pro: baixa, média e alta.
- Business: todas; rota especializada somente para crítica.

Plano desconhecido ou inválido deve falhar fechado. A classificação de urgência continua disponível a todos os planos. Não alterar billing nem resolver a nomenclatura técnica `ultra`/Business sem decisão comercial explícita.

### P1 — Limiter Gemini

**Correção planejada:** estender o controle compartilhado para Gemini, com limite global e por organização, lease liberado em `finally`, expiração segura e observabilidade. Não criar nova função Vercel para isso.

### P1 — Triagem e cache

Não foi identificado no caminho revisado do worker:
- filtro determinístico conservador de baixo sinal;
- hash de análise com versão de prompt/schema/modelo;
- cache estritamente isolado por organização;
- medição consolidada de hits, misses e chamadas evitadas.

**Correção planejada:** primeiro triagem local sem LLM, preservando todos os feedbacks originais; depois cache exato, versionado e tenant-scoped. Rating significativo e texto legítimo nunca podem ser descartados.

## 5. Banco TEST — estado observado

Consulta somente leitura em `gzxvyfhaxeyurdkqdvwm`:

| Indicador | Resultado |
|---|---:|
| Feedbacks | 0 |
| Jobs totais | 0 |
| Jobs pendentes/em processamento/falhos/concluídos | 0 |
| Rascunhos recomendados em aberto | 0 |
| Sugestões pendentes | 0 |
| Assinaturas ativas | 4 Free |
| Registros atuais em `private_ai.provider_leases` | 0 |

A ausência de feedbacks e jobs significa que esta leitura não permite validar o pipeline com registros reais. Não foram criados dados de teste nesta fase.

### Cron

- Worker Inbox: ativo, a cada minuto (`* * * * *`).
- Retenção: ativa diariamente às 03:30 UTC.
- As oito execuções mais recentes consultadas do cron do worker estavam com status `succeeded`.
- Isso comprova que o agendador executou a chamada HTTP; não comprova processamento de feedback, pois a fila estava vazia.

### Schema, RLS e isolamento

- RLS habilitado nas tabelas públicas revisadas: `feedback`, `inbox_ai_jobs`, `inbox_ai_suggestions`, `inbox_replies`, `inbox_feedback_state` e `inbox_workspace_settings`.
- Políticas consultadas mantêm leitura por membro e escrita restrita a editor/admin conforme a tabela.
- A tabela `private_ai.provider_leases` está com RLS desabilitado e o advisor do Supabase sinaliza isso como alerta crítico. Porém, a verificação adicional mostrou que o schema `private_ai` não concede USAGE a `anon` nem `authenticated`, e esses papéis também não têm SELECT na tabela. Assim, não foi demonstrado acesso direto por esses papéis na configuração atual.
- Não habilitar RLS automaticamente: a tabela não tem políticas próprias e a correção precisa preservar o acesso seguro das funções privilegiadas. Manter como item de hardening para decisão técnica específica.

## 6. Interface e testes

- `InboxView.tsx` carrega o estado de Workspace em `inbox_feedback_state` e os feedbacks pela API.
- `FeedbackDetailModal.tsx` consulta o rascunho mais recente em `inbox_replies` e o apresenta para revisão humana; salvar resposta manual também cria um rascunho, sem envio.
- O modal exibe análise/urgência quando os campos persistidos existem.
- A inspeção de `tests/api` encontrou testes de `ai-engine`, mas não um arquivo dedicado `inbox-process.test.ts` para cobrir o worker completo e suas transições de estado.
- O projeto possui scripts para typecheck, build, lint e testes de API; nenhum deles foi executado nesta fase, pois o objetivo aqui foi reconhecimento sem alterações.

## 7. Capacidade Vercel

- `vercel.json` reescreve as rotas de API para `api/index.ts`.
- `api/index.ts` centraliza o despacho de rotas e documenta explicitamente o objetivo de preservar o limite de 12 funções.
- A configuração versionada declara uma única função serverless: `api/index.ts`, com `maxDuration: 60` e inclusão de `server/**/*.ts`.
- O deployment Preview associado ao HEAD desta branch estava `READY`.
- Não foi realizado deploy nesta fase.

## 8. Contrato de estados recomendado para a Fase 1

Separar o ciclo de análise do ciclo de resposta. Contrato conceitual recomendado, sem migration nesta fase:

**Análise**
- `pending`
- `processing`
- `completed`
- `retryable_failed`
- `terminal_failed`
- `ignored_low_signal` (somente após a Fase 2; feedback original permanece armazenado)

**Resposta recomendada**
- `not_required`
- `not_eligible`
- `pending`
- `processing`
- `draft_available`
- `retryable_failed`
- `terminal_failed`

Regras de integridade:
1. Falha da resposta nunca reabre análise concluída e compatível.
2. Falha da análise nunca cria resposta.
3. Plano/urgência incompatíveis resultam em `not_eligible` sem chamada de geração.
4. Elogio/pergunta sem necessidade de retorno útil pode resultar em `not_required`.
5. Rascunho válido existente é consultado antes de qualquer geração.
6. Chaves e leases sempre incluem organização; nenhum cache ou limite pode cruzar tenants.
7. Reprocessamento deve ser idempotente e manter trilha de versão/modelo.
8. Nenhuma resposta é enviada automaticamente.

A forma física de persistir esses estados (colunas, tabela auxiliar ou jobs separados) deve ser escolhida após revisar constraints, RLS, RPCs, triggers e compatibilidade com o worker atual. Preferir extensão mínima e reversível.

## 9. Plano de implementação após a Fase 0

1. **Fase 1A — Contrato e idempotência:** separar estados de análise/resposta e impedir reanálise quando a análise válida já existe.
2. **Fase 1B — Economia imediata:** consultar rascunho antes de gerar; não atualizar rascunho revisado sem regra explícita.
3. **Fase 1C — Elegibilidade:** aplicar plano × urgência no backend, sem alterar billing até decisão `ultra`/Business.
4. **Fase 1D — Gemini:** adicionar lease global/por tenant e recuperação controlada de 429/503/timeouts.
5. **Testes da Fase 1:** worker com mocks de Supabase/Gemini; sucesso, timeout, 429, 503, retry, lease expirado, duplicidade, análise já concluída, rascunho existente, plano inválido, isolamento entre tenants e falha da resposta sem reanálise.
6. Executar typecheck, testes, lint e build; só depois validar Preview. Banco principal permanece fora desta fase.

## 10. Decisões ainda pendentes

- Confirmar se `ultra` será substituído por Business ou se Business será um quarto plano.
- Definir o orçamento de geração por plano após medir consumo real.
- Definir se o rascunho gerado pode ser atualizado automaticamente quando já existe um rascunho manualmente editado/revisado. Recomendação: preservar conteúdo revisado e nunca sobrescrevê-lo silenciosamente.
- Definir fornecedor/modelo especializado Business após avaliação de custo, qualidade e privacidade.

## 11. Integridade da execução

- [x] Branch e HEAD confirmados.
- [x] Fluxo de ingestão → fila → worker → análise → resposta → UI mapeado.
- [x] Schema, RLS, cron e plano atual do banco TEST inspecionados.
- [x] Lacunas e contrato recomendado registrados.
- [x] Nenhum dado alterado.
- [x] Nenhuma migration aplicada.
- [x] Nenhum segredo alterado.
- [x] Nenhum deploy realizado.
