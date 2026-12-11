# ClarithmIA — Fase 4: Elegibilidade de respostas recomendadas

Branch: `test/vercel-multitenant`

## Objetivo
Aplicar a matriz comercial de respostas recomendadas no backend, sem restringir a análise nem a classificação de urgência do feedback.

## Regra implementada
| Plano técnico | Baixa | Média | Alta | Crítica |
|---|---:|---:|---:|---:|
| `free` | Sim | Sim | Não | Não |
| `pro` | Sim | Sim | Sim | Não |
| `business` | Sim | Sim | Sim | Sim |

A resposta só é gerada quando a análise também identifica necessidade útil de responder: intenção complaint, question, feature_request, cancellation ou recomendação explícita `draft_reply`. Elogios e intenção `other` não geram resposta automaticamente.

## Segurança e comportamento
- Worker resolve `organization_subscriptions` pela organização do job, no backend; ignora qualquer plano informado pelo navegador.
- Consulta `billing_plans.is_active`; assinatura ausente, inativa, plano ausente/desativado ou desconhecido falha fechado.
- Estados aceitos da assinatura nesta versão: `active` e `trialing`.
- A elegibilidade é aplicada depois da análise persistida e antes de `generateInboxReply`.
- Feedback e análise permanecem disponíveis mesmo quando a resposta é inelegível.
- Estado persistido `reply_status`: `not_required` ou `not_eligible`; rascunhos elegíveis continuam em `draft_available`.
- UI só consulta/exibe rascunho `ai_recommended` quando o estado é `draft_available`; rascunho manual continua separado.
- Nenhuma resposta é enviada automaticamente.
- Nenhum dado de feedback, sugestão ou resposta foi alterado manualmente nesta fase.

## Decisão comercial confirmada — Ultra foi renomeado para Business
- O código canônico passa a ser `business`; `ultra` deixa de ser aceito pelo catálogo e pelo backend.
- Preços e limites existentes são preservados integralmente: US$149/mês ou US$119/mês no equivalente anual, assentos e volume ilimitados.
- Assinaturas existentes que eventualmente usem `ultra` serão migradas para `business`, sem alterar ciclo, status, período ou provedor.
- A migration é aplicada primeiro no Supabase TEST e, após verificação, imediatamente no Production.
- Eventos históricos de billing não são reescritos; permanecem como registro do código utilizado no momento do evento.

## Testes adicionados
- Free: baixa/média permitidas; alta/crítica bloqueadas.
- Pro: baixa/média/alta permitidas; crítica bloqueada.
- Business: todos os níveis permitidos.
- Código legado `ultra`, plano desconhecido/desativado e assinatura inativa falham fechado.
- Elogio/outro sem recomendação explícita não gera resposta.

## Estado de validação
A execução de GitHub Actions `48886339703` foi aprovada integralmente, incluindo lint, typechecks, testes API, RLS, build e benchmarks de paridade dos bancos. O rename Ultra → Business é uma etapa posterior e exige nova execução do CI após o commit. Preview/Vercel não é gate operacional do projeto.

## Resultado da decisão e sincronização
- Decisão confirmada: `business` é o nome e código canônico do antigo Ultra; nenhum quarto plano foi criado.
- Migração aplicada e conferida primeiro no TEST e depois no Production.
- Ambos os catálogos agora contêm somente `free`, `pro`, `business`, com preços/limites equivalentes nos dois projetos.
- Nenhuma assinatura estava no plano `ultra` nos dois ambientes; portanto, nenhuma assinatura precisou ser convertida.
- Constraint `billing_plans_code_check` e RPC `simulate_billing_action` aceitam `business` e não aceitam `ultra`.
- Eventos históricos não foram alterados.
- A nova execução de GitHub Actions após a renomeação ainda é necessária antes de declarar a etapa validada.
