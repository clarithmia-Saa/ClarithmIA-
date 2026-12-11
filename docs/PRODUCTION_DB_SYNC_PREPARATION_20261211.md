# Preparação de sincronização Supabase TEST → Production

**Data:** 11/12/2026  
**Branch:** `test/vercel-multitenant`  
**Escopo desta etapa:** inventário read-only e plano de reconciliação.  
**Projetos:** TEST `gzxvyfhaxeyurdkqdvwm`; Production `tawvmtfqvcniaoqovpzq`.

## Decisão

**Não aplicar migrations em Production ainda.** A autorização recebida cobre a preparação; esta etapa não executou DDL/DML em Production, não copiou dados e não alterou histórico de migrations.

## Estado observado

Ambos os projetos responderam como `ACTIVE_HEALTHY` (PostgreSQL 17.11).

No schema `public`, o inventário retornou:

| Objeto | TEST | Production |
|---|---:|---:|
| Tabelas | 32 | 32 |
| Policies RLS | 55 | 55 |
| Índices | 106 | 104 |
| Funções públicas | 34 | 32 |
| Triggers públicos | 17 | 15 |

Todas as tabelas públicas inventariadas têm RLS habilitado nos dois projetos. O inventário não encontrou tabelas públicas com RLS desabilitado.

As dez tabelas `inbox_*` estão presentes nos dois ambientes. Portanto, não há necessidade de criar tabelas Inbox nesta sincronização específica.

## Divergência confirmada da Fase 1A

| Objeto | TEST | Production |
|---|---|---|
| `feedback.analysis_status` | presente | ausente |
| `feedback.reply_status` | presente | ausente |
| `inbox_replies_one_ai_draft_per_feedback_uidx` | presente | ausente |
| `inbox_ai_suggestions_one_pending_reply_per_feedback_uidx` | presente | ausente |
| `sync_pending_reply_suggestion_from_draft()` | presente | ausente |
| `sync_pending_reply_suggestions_after_draft_edit()` | presente | ausente |
| Trigger `inbox_ai_suggestion_sync_from_draft` | presente | ausente |
| Trigger `inbox_reply_sync_pending_suggestions` | presente | ausente |

As colunas `feedback.analysis_details` e `feedback.analysis_schema_version` já existem nos dois ambientes. As políticas RLS relevantes de `feedback`, `inbox_replies` e `inbox_ai_suggestions` também foram encontradas em ambos; não há evidência, neste recorte, de que seja necessário recriá-las.

## Divergência do histórico de migrations

Os históricos de TEST e Production não são idênticos: há versões/timestamps distintos para migrations equivalentes e migrations presentes em apenas um dos ambientes. O TEST também contém migrations de trabalho/validação que não devem ser copiadas automaticamente para Production.

Consequência: **não usar replay integral do histórico TEST, não forçar sincronização de versões e não executar em lote todas as migrations ausentes.** A decisão deve ser baseada em diferenças reais de schema/funcionalidade e dependências, não apenas em versão registrada.

## Próximas verificações obrigatórias antes de gerar SQL executável

1. Localizar e revisar os arquivos-fonte exatos das migrations que introduziram os dois estados independentes, a unicidade do rascunho, a sincronização draft→suggestion, advisory lock e unicidade da sugestão pendente. Os caminhos inicialmente consultados no repositório não retornaram os arquivos; não reconstruir SQL a partir de nomes ou memória.
2. Comparar integralmente as definições das funções/triggers já existentes em Production com as definições requeridas pelo TEST, incluindo grants, owner, SECURITY DEFINER/INVOKER e search_path.
3. Verificar constraints/defaults/backfill de `analysis_status` e `reply_status`, além de duplicatas que possam impedir os índices únicos parciais.
4. Verificar a disponibilidade das funções auxiliares e dependências privadas usadas pelas migrations.
5. Preparar SQL incremental e ordenado, com preflight, transação quando possível, pós-checagens e plano de rollback. Separar operações que não possam ser transacionais.
6. Executar o pacote primeiro em TEST limpo/reproduzível e validar pelo GitHub Actions no SHA candidato.
7. Solicitar autorização específica antes de qualquer escrita em Production.

## Proteção de dados e operação

- Não copiar feedbacks, organizações, membros, integrações, segredos, tickets, comentários ou histórico entre ambientes.
- Não substituir definições funcionais de Production sem comparação de dependências.
- Não alterar cron/worker nem criar funções serverless adicionais como parte desta preparação.
- Vercel Preview não é gate operacional; a validação automatizada definida pelo projeto é GitHub Actions.
- A sincronização futura deve alinhar schema e comportamento, preservando os dados próprios de cada ambiente.

**Resultado:** inventário inicial concluído; divergência da Fase 1A identificada; pacote SQL ainda bloqueado pela necessidade de recuperar e revisar as migrations-fonte e suas dependências. Production permaneceu intocado.
