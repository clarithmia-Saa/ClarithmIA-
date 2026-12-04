# Reports — Etapa 1: auditoria do modelo de dados e ingestão

Data: 2026-11-15
Branch auditada: `test/vercel-multitenant`
HEAD auditado: `76c147368e0ca34e62b3c536f70177485596d957`

## Escopo e método

Auditoria somente de leitura: schema/tabelas, migrations aplicadas, contagens de dados, função Reports, policies RLS, Supabase advisors e caminhos de ingestão no backend. Nenhuma alteração de schema, dados, configuração, API ou segredo foi realizada.

Projetos:
- TESTE: `gzxvyfhaxeyurdkqdvwm`
- PRINCIPAL: `tawvmtfqvcniaoqovpzq`

## Resultado — schema e migrations

Os dois projetos têm as mesmas 14 migrations aplicadas, incluindo:
- `20261025000000_feedback`
- `20261028000000_strict_tenancy_and_rls`
- `20261104142459_integration_foundation`
- `20261112223500_reports_analytics_rpc`

As tabelas públicas e suas colunas principais estão alinhadas entre TESTE e PRINCIPAL:
- `feedback`
- `sources`
- `organizations`
- `organization_members`
- `organization_integrations`
- `integration_secrets`
- `integration_sync_runs`

Diferença de dados de tenancy observada: TESTE tem 4 organizações e 2 memberships; PRINCIPAL tem 2 organizações e 1 membership. Isso não representa divergência de migrations/schema.

## Resultado — dados presentes

Em ambos os projetos, contagens verificadas:
- `feedback`: 0
- `sources`: 0
- `organization_integrations`: 0
- `integration_sync_runs`: 0
- feedback com rating não nulo: 0
- feedback com sentimento/categoria/urgência: 0
- feedback com metadados de resolução (`resolution_status` ou `resolved_at`): 0

Conclusão: a RPC Reports está lendo uma estrutura pronta, mas ainda não há dados persistidos de feedback, fontes ou execuções de integração nos bancos consultados. A ausência de dados explica os indicadores vazios/zero atuais; não prova falha de cálculo.

## Resultado — RPC e API Reports

Migration `20261112223500_reports_analytics_rpc.sql` define `public.reports_analytics`:
- `SECURITY INVOKER`, `search_path` vazio e timezone UTC;
- exige `auth.uid()` e membership na organização solicitada;
- valida intervalo até 366 dias e filtros;
- agrega volume, sentimento, canal, urgência e tendência diária;
- declara NPS como `blocked_unverified_rating_scale`;
- declara resolução como `blocked_missing_resolution_lifecycle`.

A função existe nos dois bancos com configuração equivalente e RLS permanece aplicável. A API `server/functions/reports.ts` valida sessão Supabase e envia token do usuário, anon key e organização resolvida pela autenticação; não usa service_role para consultar a RPC.

O cliente `src/lib/reports.ts` atualmente exige exatamente uma organização por usuário. A API suporta filtros de origem, canal, sentimento e categoria.

## Resultado — ingestão

Caminhos de ingestão identificados no backend:
- X: `server/functions/connectors-x.ts`
- Zendesk: `server/functions/connectors-zendesk.ts`
- Webhook de entrada: `server/functions/webhooks-incoming.ts`

O sink `server/lib/sink.ts` persiste feedback com `organization_id` explícito e upsert por `(organization_id, dedupe_key)`; rejeita o tenant literal `default`. A normalização grava rating opcional, sentimento, categoria, tópicos, urgência, confiança, resumo e metadados.

Zendesk inclui status/priority no metadata do feedback e converte CSAT `good/bad` em ratings 5/1. Isso não constitui um ciclo completo de resolução: não há no schema um estado de resolução dedicado, histórico de transições, nem `resolved_at` estruturado. Tampouco é NPS (pergunta e escala de recomendação de 0 a 10).

Embora o catálogo de Sources liste App Store e Google Play, não foram encontrados handlers de conector correspondentes no diretório `server/functions` consultado. Não há integrações configuradas nem execuções persistidas em nenhum dos bancos no momento da auditoria.

## Lacunas e riscos priorizados

1. **P0 — ingestão real ausente nos dois bancos:** nenhuma fonte conectada, execução ou linha de feedback; validar configuração e execução ponta a ponta dos conectores antes de atribuir falha à RPC.
2. **P1 — resolução:** definir lifecycle canônico (status, eventos/transições, resolvido/reaberto e timestamp) e mapear estados de cada canal; não inferir resolução a partir de texto ou status parcial.
3. **P1 — NPS:** capturar resposta explícita de recomendação em escala 0–10, distinta de CSAT/estrelas; armazenar escala/origem da avaliação e definir elegibilidade.
4. **P1 — cobertura de conectores:** App Store e Google Play aparecem no catálogo/schema, mas handlers correspondentes não foram encontrados na estrutura consultada.
5. **P2 — filtros e histórico:** validar a semântica de source/channel e garantir consistência de timezone, deduplicação e atualização incremental após ingestão real.
6. **Segurança transversal:** Supabase advisors sinalizam em ambos os projetos ausência de policy explícita em `integration_secrets` (RLS habilitado), execução autenticada da função `public.provision_organization` SECURITY DEFINER e proteção de senha vazada desabilitada. Revisar separadamente antes de ampliar conectores.

## Performance

Advisors reportam índices ainda não utilizados (11 em TESTE, 10 em PRINCIPAL). Como as tabelas de feedback/fontes/integrações estão vazias, não remover índices com base apenas nesse alerta; reavaliar com carga real e planos de consulta.

## Decisão da etapa

- Nenhuma migration ou DDL recomendada nesta etapa.
- Não alterar os bancos até validar o primeiro fluxo de ingestão real e fechar a especificação de NPS/resolução.
- Próxima atividade recomendada: teste controlado de ingestão ponta a ponta (preferencialmente webhook em TESTE) com payload sintético, tenant real de TESTE, conferindo sync run, persistência, RLS e resultado da RPC. Depois validar conectores X/Zendesk conforme credenciais e disponibilidade.
- PRINCIPAL e branch `main` permanecem sem alterações.
