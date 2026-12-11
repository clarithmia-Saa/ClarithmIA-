# Fase 1A — Separação entre análise e resposta

**Data:** 11/12/2026  
**Branch:** `test/vercel-multitenant`  
**Escopo:** impedir que uma falha na geração de resposta provoque nova análise Gemini quando a análise atual já foi persistida e continua válida.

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

## Limites deliberados desta entrega

Esta etapa separa a reutilização da análise do ciclo de retry da resposta, mas ainda não conclui a separação física dos status no banco. O job continua tendo um status geral; a análise persistida e versionada funciona como checkpoint idempotente.

Ainda há uma janela inevitável: se a chamada de análise terminar e a gravação no banco falhar, o retry poderá precisar analisar novamente, pois não existe checkpoint persistido. Isso será tratado com desenho de transição/atomicidade na próxima parte, caso necessário.

Também não foi corrigido nesta etapa:
- Consulta de rascunho antes da geração (próxima correção econômica).
- Preservação de rascunho editado/revisado.
- Elegibilidade Free/Pro/Business.
- Limiter Gemini.
- Cache e triagem.

## Segurança e isolamento

- A consulta do feedback continua filtrando por `id` e `organization_id`.
- Nenhum estado é consultado de outra organização.
- Nenhum dado do feedback foi modificado durante a implementação.
- Nenhuma migration foi necessária: a análise usa colunas existentes.
- Nenhum segredo, cron ou banco principal foi alterado.
- Nenhuma resposta é enviada automaticamente.

## Validação

- Os commits de código foram enviados à branch de teste.
- O Vercel Preview iniciou builds automáticos para os commits.
- O primeiro build do worker isolado falhou porque o commit chegou antes do novo helper; o helper foi adicionado em commit seguinte. Esse build intermediário não representa o estado final da branch.
- A validação final depende do build do commit que contém worker, helper e testes em conjunto.
- Testes de banco com feedback real não foram executados; o banco TEST estava vazio na leitura da Fase 0.

## Próximas ações

1. Confirmar build/typecheck no commit completo.
2. Executar testes de API.
3. Se a validação estiver verde, avançar para a consulta de rascunho antes de gerar nova resposta.
4. Depois, preservar rascunhos revisados e tratar retries de resposta como etapa independente.
