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

## Decisão comercial pendente — Ultra versus Business
O banco e o catálogo atual usam `free`, `pro` e `ultra`; a constraint de `billing_plans.code` não aceita `business`. O roadmap registra que a correspondência entre Ultra e Business ainda depende de decisão comercial. Portanto:
- Não renomear nem mapear `ultra` para `business` por suposição.
- `ultra` recebe `plan_mapping_pending` e não gera novas respostas recomendadas até decisão explícita.
- A regra Business está implementada e testada como contrato, mas não há ainda plano Business provisionável no catálogo atual.
- Não houve migration: manter TEST e Production sincronizados sem alteração, evitando mudança estrutural antes da decisão.

## Testes adicionados
- Free: baixa/média permitidas; alta/crítica bloqueadas.
- Pro: baixa/média/alta permitidas; crítica bloqueada.
- Business: todos os níveis permitidos.
- Ultra pendente, plano desconhecido/desativado e assinatura inativa falham fechado.
- Elogio/outro sem recomendação explícita não gera resposta.

## Estado de validação
Primeira execução do GitHub Actions (run `48885958968`) confirmou lint e os três typechecks aprovados, mas falhou em 5 cenários do teste de integração do worker: os mocks antigos não simulavam a nova leitura de assinatura/plano. Os testes unitários da matriz passaram. Os mocks foram atualizados para responder com assinatura Pro ativa e plano habilitado; aguarda-se nova execução do CI para validar a correção. Preview/Vercel não é gate operacional do projeto.

## Próxima decisão necessária
Confirmar se o plano técnico `ultra` será o plano comercial Business ou se Business será um quarto plano. Não alterar catálogo, billing, preços, constraints ou assinaturas sem essa decisão.
