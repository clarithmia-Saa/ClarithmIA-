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


## Execução incremental — Inbox AI Fase 1A (11/12/2026)

**Autorização:** usuário autorizou a sincronização e determinou que divergências de versões/timestamps do histórico não sejam tratadas como bloqueio. Também solicitou que TEST e Production permaneçam sincronizados a cada etapa.

### Estratégia aplicada

- TEST permaneceu como referência e não foi reaplicado o backfill de estados, pois a migration já estava presente. Reexecutar o backfill poderia redefinir estados operacionais atuais.
- Antes de criar índices únicos em Production, foram consultadas duplicatas: zero drafts AI duplicados e zero sugestões pendentes duplicadas.
- Não foram copiados dados entre ambientes.
- As migrations foram recuperadas da pasta real `supabase/migrations` da branch. O caminho correto e os nomes encontrados diferem dos caminhos tentados anteriormente.

### Alterações aplicadas em Production

1. Estados independentes `feedback.analysis_status` e `feedback.reply_status`, constraints e backfill compatível.
2. Índice único parcial `inbox_replies_one_ai_draft_per_feedback_uidx`.
3. Funções e triggers de sincronização entre draft e sugestão pendente.
4. Índice único parcial `inbox_ai_suggestions_one_pending_reply_per_feedback_uidx`.
5. Reaplicada a definição-fonte da migration advisory lock para que as definições de função coincidam exatamente com TEST.

### Pós-checagem

- Os dois estados estão presentes como NOT NULL em ambos os bancos.
- Os dois índices únicos parciais estão presentes em ambos, com definições idênticas.
- As duas funções existem em ambos e seus hashes de `pg_get_functiondef` coincidem:
  - `sync_pending_reply_suggestion_from_draft`: `39c162d1dd402e6e9656e2f79fe195dc`
  - `sync_pending_reply_suggestions_after_draft_edit`: `ceb34bab16229504f92f9c63887337b2`
- Os dois triggers estão presentes em ambos com as mesmas definições.
- RLS já estava habilitado nas tabelas públicas inventariadas; nenhuma policy foi alterada nesta etapa.
- Os históricos de migrations continuam com timestamps/nomenclaturas diferentes por projeto, conforme autorizado; isso não foi forçado nem reescrito.
- Nenhum feedback, organização, membro, integração, segredo, ticket ou comentário foi copiado ou apagado.

**Resultado:** sincronização funcional da Fase 1A do Inbox aplicada em Production e verificada contra TEST. Não significa que todos os schemas do produto estejam globalmente idênticos; permanecem divergências históricas/estruturais fora deste pacote, que devem ser reconciliadas por escopo sem replay indiscriminado.


## Auditoria comparativa adicional — TEST x Production (11/12/2026)

### Método e escopo

Comparação direta dos catálogos PostgreSQL em `public` e `private`, sem copiar dados:
- tabelas, colunas (tipo, nulabilidade e default), constraints, índices, triggers, políticas RLS, views e funções;
- extensões instaladas;
- tarefas `pg_cron`;
- privilégios do schema privado `private_ai`;
- definição e configuração das funções com hashes divergentes.

### Resultado estrutural

| Objeto | TEST | Production | Diferenças |
|---|---:|---:|---:|
| Tabelas | 32 | 32 | 0 |
| Colunas | 359 | 359 | 0 |
| Constraints | 206 | 206 | 0 |
| Índices | 106 | 106 | 0 |
| Triggers | 17 | 17 | 0 |
| Políticas RLS | 55 | 55 | 0 |
| Views | 0 | 0 | 0 |
| Funções | 45 | 45 | 0 nomes ausentes |

As 20 diferenças inicialmente detectadas em hashes de funções foram inspecionadas. Sete eram formatação/whitespace ou formas equivalentes de expressar a mesma regra. A oitava, `public.reports_analytics(...)`, era divergência funcional real: TEST já retornava distribuições adicionais, cobertura de dados, resolução do Inbox e métricas de tickets; Production ainda executava a versão anterior e não suportava sentimento misto. A definição oficial da migration `20261209140000_reports_analytics_expansion.sql` foi aplicada em Production. Hash final coincidente nos dois bancos: `d483773dcc2f660c39a4b292ac7f5f97`. SECURITY INVOKER e configuração UTC preservadas.

### Agendamentos

- Extensões instaladas coincidem: pg_cron, pg_net, pg_stat_statements, pgcrypto, plpgsql, supabase_vault e uuid-ossp.
- Ambos mantêm `clarithmia-inbox-retention` e `clarithmia-sentiment-digests` ativos.
- TEST possuía um agendamento adicional `clarithmia-inbox-ai-worker` que chamava URL com header de bypass de proteção Vercel; Production não possuía esse job.
- O job de TEST foi removido, alinhando os agendamentos dos dois bancos e eliminando essa dependência operacional Vercel. Não foi criado job substituto; não há workflow GitHub Actions identificado que execute o worker de Inbox automaticamente. O worker não deve ser considerado operacionalmente agendado até existir um mecanismo aprovado e validado.
- Nenhum job de retenção ou digest foi alterado.

### Segurança — observação pendente

A ferramenta de inventário reporta RLS desabilitado em `private_ai.provider_leases` nos dois projetos. Verificação direta confirmou que `anon` e `authenticated` não possuem USAGE no schema `private_ai` nem privilégios de leitura/escrita nessa tabela. Portanto, não foi demonstrada exposição pela Data API; ainda assim, RLS desabilitado é uma lacuna de defesa em profundidade. Não foi alterado automaticamente porque habilitar RLS sem políticas pode interromper o worker. Remediação exige definir primeiro o modelo de acesso de `service_role`/backend e validar no TEST.

### GitHub Actions

O workflow `.github/workflows/ci.yml` concluiu com sucesso no commit `69a3d9a1d6b8b5b86edbeb7fd99c3190ffacec93`. O workflow Preview HTTP não foi usado como gate, conforme a decisão de retirar Vercel da validação operacional.

### Conclusão

A única divergência funcional concreta encontrada neste escopo foi a implementação de Reports Analytics, agora sincronizada. O agendamento extra do worker de TEST foi removido para igualar Production e retirar a dependência de Vercel. Estrutura SQL de aplicação e extensões instaladas estão equivalentes nos catálogos comparados. Históricos de migrations, dados, usuários, storage e configurações operacionais externas não foram forçados a coincidir.
