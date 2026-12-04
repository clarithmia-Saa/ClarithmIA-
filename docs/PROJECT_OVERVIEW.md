# ClarithmIA

## Visão geral
ClarithmIA é uma plataforma SaaS de inteligência de feedback e experiência do cliente. O objetivo é reunir opiniões recebidas de diferentes canais, organizar e analisar esse conteúdo e transformá-lo em indicadores e insights úteis para equipes e organizações.

## Principais módulos
- **Contas e organizações:** cadastro, autenticação, onboarding, membros e permissões.
- **Fontes de dados:** conexão de canais, ingestão, normalização e persistência de feedbacks.
- **Análise:** classificação de sentimento, temas, intenção, urgência e identificação de prioridades.
- **Painéis e relatórios:** inbox, filtros, métricas, tendências e relatórios executivos.
- **Integrações:** conectores e webhooks para receber dados de serviços externos.
- **Planos e notificações:** limites por plano, cobrança e comunicações transacionais.

## Arquitetura
- **Frontend e backend:** aplicação web e funções de API hospedadas na Vercel.
- **Dados e autenticação:** Supabase, incluindo PostgreSQL, Auth e políticas de acesso.
- **Email transacional:** integração com Resend em avaliação/implementação; domínio próprio e configuração SMTP personalizada dependem da disponibilidade de um domínio.
- **CI e validação:** GitHub Actions, testes automatizados e Preview Deployments da Vercel.

## Segurança e isolamento
O sistema é multi-organização (multi-tenant). Os dados e operações devem respeitar o contexto da organização, suas associações e permissões. Políticas RLS, validação de autorização no backend e testes de isolamento entre organizações são requisitos essenciais. Segredos de servidor nunca devem ser expostos ao frontend.

## Ambientes e estratégia de branches
- Repositório: `clarithmia-Saa/ClarithmIA-`.
- Branch de desenvolvimento e validação: `test/vercel-multitenant`.
- Branch de produção: `main`.
- Supabase de teste: projeto `gzxvyfhaxeyurdkqdvwm` (ClarithmIA-SaaS).
- Supabase principal: projeto `tawvmtfqvcniaoqovpzq` (clarithmia@gmail.com's Project).
- Vercel: projeto `prj_f5tiHw94eaFsiFKCCbJ4SdTymT9f`.

Toda mudança deve ser desenvolvida e validada primeiro na branch de teste e, quando aplicável, no Supabase secundário. A `main` e o Supabase principal só podem ser alterados com autorização explícita. Merge não é automático: exige revisão, evidências de CI/deploy e autorização explícita para o PR correspondente.

## Histórico recente e estado confirmado (11/11/2026)

### Concluído
1. O PR #10 integrou 14 commits de `test/vercel-multitenant` em `main`, pelo merge commit `e2adb19519c328f486505e498c8494246dd55fb2`.
2. O workflow geral da Main associado à integração anterior concluiu com sucesso.
3. O deploy de produção associado ao PR #10 ficou `READY`, com alias `https://clarithm-ia.vercel.app`.
4. O PR #11 (`Fix Supabase migration version correspondence`) foi revisado e mergeado em 11/11/2026.
   - Merge commit: `891f065ea2b263848c0be8f80ea0f7dafb3e187a`.
   - Branch de origem: `fix/migration-version-alignment`; destino: `main`.
   - CI do commit de origem `0c14797fff0af7b5cc36813b6f4d559c4d1c715f` concluiu com sucesso.
   - O PR alterava três arquivos de migrations apenas por renomeação, com zero adições e zero remoções de linhas SQL.
5. Os arquivos de integração agora correspondem às versões já registradas no histórico remoto do Supabase principal: `20261104142459_integration_foundation.sql`, `20261104142523_integration_atomic_operations.sql` e `20261104142550_integration_secret_context_aad.sql`.

### Em aberto / limitações
- O merge do PR #11 alterou o código/documentação de migrations na `main`, mas **não aplicou migrations nem alterou o banco Supabase**.
- O Preview da Vercel do PR #11 ficou `READY`; isso não substitui uma verificação pós-merge da produção.
- O check de Supabase Preview não foi executado porque a criação de Preview Branches está desativada. Não habilitar esse recurso nem gerar custos sem autorização.
- O histórico do Supabase principal foi consultado antes do merge e apresentou 11 migrations, incluindo as três versões de integração acima. Recomenda-se repetir a consulta somente de leitura após o merge para confirmar o estado atual.
- Consulta somente de leitura em 11/11/2026 confirmou 14 registros no histórico de migrations do Supabase de teste e 11 no principal.
- O repositório contém 11 migrations comuns em `main` e uma migration adicional de índices na branch de teste. O banco de teste também contém dois registros históricos sem arquivos SQL correspondentes no repositório: `remove_untracked_rls_event_trigger` e `tighten_public_table_grants_for_tenant_rls`.
- A comparação somente de leitura dos snapshots SQL confirmou igualdade entre os dois bancos quanto aos grants de `anon`, `authenticated` e `service_role` nas tabelas públicas, às políticas RLS e ao estado RLS das sete tabelas. Também não há event triggers customizados em nenhum dos projetos; existem apenas os event triggers internos do Supabase.
- Portanto, os efeitos atualmente observáveis associados a `remove_untracked_rls_event_trigger` e `tighten_public_table_grants_for_tenant_rls` não representam diferença funcional entre os ambientes. Os registros extras continuam presentes apenas no ledger do banco de teste e seu SQL original não foi localizado no histórico acessível do GitHub; preservar os registros, sem inventar migrations inversas ou editar o ledger.
- Há ainda divergência no ledger das três migrations de integração: no teste, versões `20261104135719`, `20261104135722` e `20261104135725` mantêm nomes antigos `202611030...`; no principal, as versões registradas são `20261104142459`, `20261104142523` e `20261104142550`, correspondentes aos arquivos atuais. Não editar o histórico automaticamente.
- A migration `20261111170107_add_composite_fk_indexes.sql` está aplicada apenas no Supabase de teste. Nenhuma migration foi aplicada no Supabase principal como parte desta auditoria.
- As migrations de teste consideradas descartáveis não devem ser removidas do histórico remoto sem identificação, verificação e autorização específicas.

## Atualização — auditoria multi-tenant (11/11/2026)

### Política de custo do projeto
- O ClarithmIA deve ser desenvolvido e operado com recursos gratuitos. Recursos pagos não são requisitos nem bloqueadores; quando relevantes, serão apenas documentados como opções.
- Supabase Leaked Password Protection depende do plano Pro ou superior, conforme a documentação oficial. Não habilitar nem recomendar upgrade como requisito: manter o projeto gratuito e registrar o aviso do Advisor como limitação conhecida.
- Supabase Preview Branches permanecem desativadas para evitar custos.

### Correção aplicada no ambiente de teste
- Criada a migration `20261111170107_add_composite_fk_indexes.sql` na branch `test/vercel-multitenant`.
- Aplicada somente no Supabase de teste `gzxvyfhaxeyurdkqdvwm`; versão registrada: `20261111170107` (`add_composite_fk_indexes`).
- Índices criados e verificados:
  - `integration_secrets_integration_org_idx` em `(integration_id, organization_id)`.
  - `integration_sync_runs_integration_org_idx` em `(integration_id, organization_id)`.
- Nenhuma alteração na `main` ou no Supabase principal.

### Revisão de segurança
- `integration_secrets` continua com RLS habilitada, sem políticas para acesso direto; não abrir acesso a usuários comuns.
- `provision_organization` permanece SECURITY DEFINER e executável por `authenticated`, conforme previsto na migration existente e necessário ao fluxo RPC de onboarding. O backend valida o JWT com Supabase Auth e encaminha o token do próprio usuário; não usa service_role. Não revogar EXECUTE sem substituir o fluxo por desenho equivalente.
- Advisor ainda aponta o aviso de SECURITY DEFINER como revisão contextual e RLS sem policy como informativo/intencional.
- Leaked Password Protection permanece desativado por ser recurso pago (Pro+).
- Performance Advisor deixou de apontar FKs sem índice. Ainda lista 11 índices como não utilizados; não removidos, pois métricas de uso em banco de teste vazio não justificam exclusão.

### Validação executada (11/11/2026)
- CI do commit `5421330cee12ec3face1e082d2c09309225ea727`: sucesso. Incluiu lint, typechecks, auditoria de dependências sem vulnerabilidades high/critical, testes de API, política/recuperação de senha, testes de integração RLS e build.
- Testes HTTP multi-tenant do mesmo commit: sucesso. O workflow confirmou deployment Preview READY, presença das credenciais de teste e execução dos testes HTTP autenticados entre organizações.
- Execuções: [CI #43064133164](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43064133164) e [HTTP multi-tenant #43064133082](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43064133082).
- Os dois índices compostos foram consultados diretamente no Supabase de teste e existem nas colunas esperadas.
- O Security Advisor continua reportando: RLS sem policy em `integration_secrets` (intencional para bloquear acesso direto), `provision_organization` SECURITY DEFINER executável por authenticated (RPC de onboarding revisada, não revogar sem substituir o fluxo) e Leaked Password Protection desativado (recurso pago, não bloqueador).
- A validação automatizada de isolamento passou; manter testes regressivos multi-tenant em cada alteração relevante.

## Próximas fases — ordem de execução

### Fase 1 — Verificação pós-merge
1. Confirmar que o PR #11 está fechado como merged e que o commit `891f065ea2b263848c0be8f80ea0f7dafb3e187a` está na `main`.
2. Verificar a execução de CI e o deploy de produção disparados após o merge.
3. Consultar o histórico de migrations do Supabase principal em modo somente leitura e comparar com os arquivos da `main`.
4. Não aplicar migrations automaticamente; reportar qualquer divergência antes de agir.

### Fase 2 — Revalidar ambientes e configuração
1. Recuperar/confirmar permissão de leitura do Supabase de teste.
2. Comparar configuração e histórico de migrations entre os ambientes, distinguindo diferenças intencionais de resíduos.
3. Auditar variáveis de ambiente e integrações GitHub Actions/Vercel, sem expor valores secretos.
4. Manter Preview Branches do Supabase desativado enquanto houver restrição de custo; usar validações estáticas e consultas somente de leitura quando possível.

### Fase 3 — Validar segurança multi-tenant
1. Testar autenticação e associação de usuários a organizações.
2. Verificar autorização no backend e políticas RLS.
3. Executar testes negativos de acesso cruzado entre organizações e de permissões por papel.
4. Registrar evidências e corrigir falhas primeiro na branch de teste.

### Fase 4 — Validar funcionalidades centrais
1. Testar ingestão, normalização, persistência e deduplicação de feedbacks.
2. Validar conectores e webhooks com contas de teste.
3. Avaliar classificação por IA, temas, sentimento, intenção e urgência.
4. Validar inbox, filtros, painéis, métricas, relatórios e exportações.

### Fase 5 — Completar operação SaaS
1. Validar planos, limites e cobrança.
2. Finalizar emails transacionais e notificações.
3. Revisar observabilidade, logs, backups, recuperação e plano de rollback.
4. Executar testes de regressão, desempenho e segurança antes de qualquer release.

### Fase 6 — Preparação e release de produção
1. Fazer auditoria final da branch de teste e dos recursos externos.
2. Revisar o PR de release, CI, deploy e diferenças de banco.
3. Obter autorização explícita para merge e para qualquer alteração no Supabase principal.
4. Após release, verificar deploy, rotas críticas, autenticação, integrações e sinais de erro.

## Regras de segurança operacional
- Não fazer merge, alterar `main`, aplicar migrations ou modificar o Supabase principal sem autorização explícita.
- Não apagar migrations nem reescrever histórico remoto como limpeza automática.
- Não considerar Preview de Supabase como obrigatório enquanto o recurso estiver desativado por custo; registrar essa limitação claramente.
- Não declarar uma etapa concluída sem evidência verificável.
- Segredos e tokens nunca devem ser incluídos neste documento, commits, logs públicos ou frontend.

## Estado e limites
Este documento registra o plano e o estado observado em 11/11/2026. A validação CI e HTTP multi-tenant do commit `5421330cee12ec3face1e082d2c09309225ea727` passou. A reconciliação dos históricos de migrations do Supabase de teste permanece pendente e deve ser feita com procedimento explícito, sem alterar o banco principal. O documento não significa que todos os módulos do produto estejam concluídos. Atualizar esta seção após cada marco com links, commits, execuções e resultados verificáveis.

## Consolidação do Backend — atualização final da auditoria (11/11/2026)

> Esta seção registra o estado mais recente e prevalece sobre observações históricas anteriores deste documento quando houver divergência de contagem ou de estado dos índices.

### Código e APIs — branch `test/vercel-multitenant`

- Revisado o tratamento de leitura de fontes: falhas do Supabase não são mascaradas como catálogo vazio; modo persistente sem registros retorna lista vazia real, sem fabricar fontes ou métricas; POST/PATCH exigem confirmação de persistência.
- Os handlers de webhook e o adaptador Vercel aplicam limites de tamanho ao corpo recebido. A leitura por stream interrompe o consumo quando o limite é excedido.
- O cliente HTTP mantém o timeout ativo até concluir a leitura do corpo da resposta, e o armazenamento de integrações possui timeout e limite de bytes também durante a leitura do stream.
- A rotação de segredos pagina por `integration_id, secret_type`, chave única definida no banco. Cada página é persistida antes de buscar a próxima, mantendo o uso de memória limitado e permitindo repetição segura após falha parcial, por meio do upsert atômico.
- Os segredos continuam criptografados no backend e não são retornados nas respostas da API.

### Testes acrescentados e validação automatizada

- Acrescentados testes para: timeout durante leitura do body do upstream; timeout do armazenamento de integrações durante leitura do body; resposta de armazenamento acima do limite; leitura de requisição por stream; cancelamento de body acima do limite.
- Commit validado: `81d5593506056450732ee2ba486f33dcc73c10f2`.
- CI geral: sucesso — [execução #43084301996](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43084301996). Incluiu instalação, audit de dependências com bloqueio em vulnerabilidades high/critical, lint, typechecks frontend/Vercel/API/testes, testes API, Vercel, política e recuperação de senha, RLS de integração e build.
- HTTP multi-tenant: sucesso — [execução #43084302283](https://github.com/clarithmia-Saa/ClarithmIA-/actions/runs/43084302283). O workflow encontrou o Preview exato do commit em estado READY, confirmou credenciais de teste e concluiu os testes HTTP autenticados de isolamento.
- O resultado positivo do `npm audit --audit-level=high` não significa ausência total de avisos: a auditoria anterior identificou 7 vulnerabilidades moderadas em dependências. Não há vulnerabilidades high/critical bloqueando o pipeline. Recomenda-se tratar a atualização dessas dependências em tarefa isolada, com revisão de compatibilidade.

### Estado dos bancos Supabase — consulta somente de leitura

- Supabase teste `gzxvyfhaxeyurdkqdvwm`: 12 migrations registradas.
- Supabase principal `tawvmtfqvcniaoqovpzq`: 12 migrations registradas.
- Ambos registram a migration `20261111170107_add_composite_fk_indexes`.
- Consulta direta a `pg_indexes` confirmou nos dois projetos:
  - `integration_secrets_integration_org_idx` em `(integration_id, organization_id)`.
  - `integration_sync_runs_integration_org_idx` em `(integration_id, organization_id)`.
- As três migrations históricas de integração ainda possuem versões diferentes entre os ledgers de teste e principal. No teste, as versões são `20261104135719`, `20261104135722` e `20261104135725`; no principal, `20261104142459`, `20261104142523` e `20261104142550`. Os nomes/versões não estão reconciliados. Não reescrever ou apagar esse histórico como parte desta consolidação.
- Nenhuma migration foi aplicada durante esta etapa de fechamento. Nenhuma alteração de schema foi feita nesta atualização documental.

### Advisories restantes (ambos os projetos)

- `integration_secrets`: RLS habilitada sem policies, intencional para impedir acesso direto de `anon` e `authenticated`; o backend usa operações privilegiadas controladas.
- `provision_organization`: aviso sobre função `SECURITY DEFINER` executável por `authenticated`. Mantida por integrar o onboarding RPC existente; não revogar sem redesenhar e testar o fluxo de provisionamento.
- Leaked Password Protection: desativado, pois depende de plano pago. Não é requisito para o projeto gratuito.
- Performance Advisor: 11 índices não utilizados no projeto de teste e 10 no principal. Não removidos: o baixo uso em ambientes de teste não prova que sejam dispensáveis.
- Referências de remediação: [RLS enabled without policy](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [SECURITY DEFINER callable by authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable), [unused indexes](https://supabase.com/docs/guides/database/database-linter?lint=0005_unused_index), [Leaked Password Protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).

### Limites desta conclusão e próximo marco

- A auditoria de APIs, segurança multi-tenant, persistência, integrações e pipeline de validação foi concluída na branch de teste com os resultados acima.
- Permanecem como riscos conhecidos e documentados: avisos de Advisor contextualizados, vulnerabilidades moderadas em dependências e divergência de versões históricas das migrations de integração.
- Isso não certifica que todos os módulos funcionais do produto (conectores externos reais, IA, dashboards, billing e notificações) estejam prontos para produção; esses pertencem às fases funcionais seguintes.
- A branch `main` e o Supabase principal não foram alterados nesta consolidação. Não houve merge. Qualquer integração futura depende de auditoria final de diferenças e autorização explícita.


## Próxima etapa — desenvolvimento do Frontend e integração Full Stack

Esta é a sequência de execução vigente para a próxima etapa do produto. Ela complementa o histórico de backend acima e prevalece sobre planos anteriores que indiquem outra ordem para o desenvolvimento do Frontend.

### Princípios de execução

- Trabalhar exclusivamente na branch `test/vercel-multitenant`. Não modificar `main` e não fazer merge sem autorização explícita.
- Preservar o Backend já consolidado. Antes de adaptar ou reescrever qualquer API, auditar sua implementação, contratos, autenticação, autorização, persistência e testes existentes.
- Adaptar o Frontend à arquitetura e aos contratos reais do Backend sempre que possível; corrigir o Backend apenas quando a auditoria demonstrar uma falha ou incompatibilidade real.
- Desenvolver em ciclos curtos: **auditoria → implementação → integração real → testes → correções → validação → próximo módulo**. Não construir todas as telas com dados fictícios para só depois conectar o Backend.
- Priorizar ferramentas e recursos gratuitos. Nenhuma etapa pode depender de plano pago; recursos pagos podem ser citados apenas como opcionais.
- Não inserir segredos no código, no Frontend, em commits ou neste documento. Usar somente variáveis públicas apropriadas no navegador e manter chaves privilegiadas exclusivamente no servidor.
- Não declarar uma etapa concluída sem evidências verificáveis de código, testes, Preview e, quando aplicável, validação manual no dispositivo.

### Fase 1 — Arquitetura visual e Design System

1. Auditar a estrutura atual do Frontend, estilos, componentes, rotas, navegação, dependências e responsividade.
2. Definir com o usuário a direção visual: preservar a identidade atual da ClarithmIA como base ou realizar uma reformulação mais ampla. Não iniciar mudanças visuais abrangentes antes de ouvir e registrar as ideias do usuário.
3. Organizar tokens visuais, tipografia, cores, espaçamentos, estados, componentes reutilizáveis e padrões de interação.
4. Definir a estrutura responsiva para celular, tablet e desktop, priorizando uso real em dispositivos móveis.
5. Validar a base visual e registrar decisões antes de avançar para as telas dos módulos.

**Critério de saída:** direção visual aprovada pelo usuário, estrutura de componentes documentada e base responsiva validada no Preview.

### Fase 2 — Interfaces principais e fluxos de entrada

1. Implementar ou revisar a Landing Page.
2. Implementar cadastro, login, logout e recuperação de senha.
3. Integrar os fluxos de autenticação ao Supabase Auth já configurado, incluindo estados de carregamento, erros e sessões.
4. Implementar o Onboarding e conectá-lo ao fluxo real de provisionamento de organização e associação de usuário já existente no Backend.
5. Implementar a estrutura do Dashboard, layout autenticado, navegação e proteção de rotas.
6. Testar os fluxos completos em telas móveis e desktop, sem simular sucesso quando a operação real falhar.

**Critério de saída:** usuário consegue percorrer os fluxos reais de entrada e chegar ao ambiente autenticado, com persistência e autorização verificadas.

### Fase 3 — Integração Full Stack dos módulos principais

Executar módulo por módulo, mantendo o ciclo de auditoria, implementação, integração e validação:

1. **Inbox:** listagem real de feedbacks, filtros, estados vazios, paginação e ações autorizadas.
2. **Sources:** cadastro e gerenciamento de fontes, status de conexão e integração com endpoints e webhooks existentes.
3. **Reports:** métricas, tendências, filtros e relatórios baseados em dados persistidos e consultas reais.
4. **Workspace:** contexto e recursos da organização, membros e permissões conforme os contratos existentes.
5. **Billing e configurações:** apresentar limites e configurações compatíveis com o produto gratuito; não tornar cobrança ou funcionalidades pagas requisitos para uso ou conclusão do projeto.

Para cada módulo:
- auditar primeiro endpoints, tipos, respostas, erros, políticas RLS e permissões;
- mapear a interface aos contratos reais;
- implementar estados de carregamento, vazio, sucesso e falha;
- conectar ao Supabase/APIs sem introduzir dados fictícios no fluxo de produção;
- testar isolamento entre organizações e permissões por papel quando houver dados organizacionais;
- registrar arquivos, testes, resultados e pendências.

**Critério de saída:** cada módulo implementado e validado individualmente com dados reais, sem regressão nos módulos já concluídos.

### Fase 4 — Auditoria e validação integrada

1. Percorrer os fluxos completos: cadastro, autenticação, onboarding, navegação e operações dos módulos.
2. Validar persistência, consistência dos dados, tratamento de falhas e recuperação de sessão.
3. Reexecutar testes de autorização, RLS e isolamento multi-tenant, incluindo tentativas negativas de acesso cruzado entre organizações.
4. Verificar responsividade, acessibilidade básica, estados de interface e compatibilidade entre navegadores/dispositivos disponíveis.
5. Executar lint, typecheck, testes automatizados, build e workflows de CI; inspecionar o Preview correspondente ao commit.
6. Corrigir falhas na branch de teste e repetir as validações afetadas.

**Critério de saída:** fluxos integrados aprovados, testes relevantes verdes e riscos restantes explicitamente documentados.

### Fase 5 — Chat de IA

O Chat de IA será desenvolvido depois da consolidação das interfaces e dos módulos principais, evitando acoplar a experiência conversacional a contratos ainda instáveis.

1. Auditar o Backend de IA já existente e identificar endpoints, provedores, limites, contexto e mecanismos de segurança.
2. Definir a experiência visual do Chat e seus estados de conversa.
3. Integrar a interface à orquestração/backend existente, sem expor chaves ou credenciais no navegador.
4. Permitir uso contextual dos dados da organização apenas após validar autorização e isolamento multi-tenant.
5. Avaliar integração com Inbox, Reports e Workspace conforme capacidades já suportadas.
6. Implementar tratamento de erros, limites, histórico e estados de carregamento.
7. Testar segurança, custo operacional e alternativas gratuitas; não depender de serviços pagos para considerar o projeto funcional.

**Critério de saída:** Chat integrado ao Backend real, com contexto autorizado, tratamento de falhas e custos/limitações documentados.

### Fase 6 — Consolidação e preparação para release

1. Fazer auditoria geral de código, dependências, segurança, acessibilidade, desempenho e experiência responsiva.
2. Executar regressão completa dos módulos e fluxos críticos.
3. Atualizar documentação técnica, variáveis de ambiente necessárias (sem valores secretos), instruções de execução e resultados de validação.
4. Revisar diferenças entre a branch de teste e `main`, CI, Preview e impactos externos.
5. Apresentar relatório final com falhas, riscos e evidências.
6. Solicitar autorização explícita antes de qualquer PR/merge para `main) ou alteração no Supabase principal.

**Critério de saída:** release preparado e auditado; merge e mudanças em produção continuam bloqueados até autorização expressa do usuário.

### Registro de andamento

Atualizar esta seção ao fim de cada fase ou marco relevante, informando:
- fase e tarefa concluída;
- arquivos/componentes e APIs afetados;
- commit da branch de teste;
- testes e workflows executados, com links e resultados;
- URL/estado do Preview quando houver;
- validações manuais ainda necessárias;
- falhas, limitações e decisões pendentes do usuário.

**Próxima ação imediata:** ouvir e registrar as ideias do usuário para a identidade visual e as interfaces antes de iniciar alterações visuais. A auditoria técnica do Frontend pode orientar o planejamento, mas não deve antecipar nem substituir essa decisão.


## Diretrizes de produto — responsabilidades dos módulos e papel central da IA (12/11/2026)

Esta seção registra as decisões de produto discutidas para orientar o desenho das interfaces e as fases futuras. Ela **não autoriza nem representa uma alteração da arquitetura técnica, do Backend consolidado, do banco de dados ou dos contratos de API**. Qualquer mudança técnica futura deverá passar por auditoria, planejamento e validação na branch de teste.

### Responsabilidades dos módulos

- **Dashboard — visão executiva e monitoramento:** apresentar por padrão uma visão consolidada da organização, reunindo indicadores e sinais relevantes de todas as integrações conectadas. Deve facilitar a compreensão rápida da saúde da experiência do cliente, com KPIs gerais, sentimento, volume e evolução recente, tendências, alertas, fontes e feedbacks recentes relevantes. Pode permitir filtrar por período e por fonte para investigar uma integração específica, sem se transformar em uma ferramenta de análise histórica profunda.
- **Sources — origens e integrações:** conectar, configurar e acompanhar as fontes de dados, seus estados operacionais e informações individuais de cada integração. Deve permitir compreender a origem dos feedbacks e consultar o contexto específico de uma fonte.
- **Inbox — operação sobre feedbacks individuais:** centralizar a consulta, filtragem, organização e gestão dos feedbacks recebidos, incluindo seus metadados, categorias, sentimentos, urgência e ações autorizadas. Não deve ser substituída por listagens resumidas no Dashboard ou por respostas conversacionais da IA.
- **Reports — investigação analítica e comunicação de resultados:** oferecer análises aprofundadas, históricas e comparativas, segmentação por período, canal/fonte e categorias, identificação de padrões e problemas recorrentes, além de relatórios e exportações (por exemplo, CSV/PDF) quando suportados. A personalização de relatórios poderá evoluir por etapas: começar com relatórios e análises predefinidos e avaliar posteriormente a montagem personalizada pelo usuário. Reports não deve duplicar o papel de monitoramento rápido do Dashboard.
- **AI Chat — inteligência conversacional transversal:** funcionar como a interface central para perguntar, investigar, cruzar e interpretar informações da organização, explicar padrões e apoiar decisões. Deve conectar conceitualmente os módulos sem substituir suas experiências especializadas.
- **Workspace — administração da organização:** concentrar informações da organização, membros, convites, papéis, permissões e preferências administrativas conforme os recursos existentes.

### Distinção entre Dashboard e Reports

Os dois módulos podem utilizar as mesmas métricas e a mesma camada de dados, mas devem oferecer experiências e objetivos diferentes:

- Dashboard responde: **“Como está a experiência dos meus clientes?”**. Prioriza visão consolidada, leitura rápida, monitoramento e identificação de sinais que merecem atenção.
- Reports responde: **“O que aconteceu, como evoluiu, onde ocorreu e quais fatores ajudam a explicar o resultado?”**. Prioriza análise aprofundada, histórico, comparação, segmentação e apresentação/exportação de conclusões.
- Indicadores podem aparecer nos dois módulos quando necessário, mas com níveis de profundidade diferentes. No Dashboard, são resumos e alertas; em Reports, são exploráveis, comparáveis e contextualizados.
- Filtros globais de período e fonte podem existir no Dashboard para segmentação rápida. Reports deve oferecer filtros e comparações mais avançados.
- O Dashboard pode destacar feedbacks recentes/críticos, mas a consulta e gestão operacional de feedbacks continuam sendo responsabilidade da Inbox.

### Papel do AI Chat como motor central do produto

A visão de produto é que a IA ajude o usuário a entender o que está acontecendo, por que está acontecendo e o que pode fazer a respeito. Os módulos continuam entregando valor por conta própria; o Chat agrega inteligência transversal.

Capacidades funcionais desejadas para especificação e implementação futura:

1. **Inteligência conversacional:** responder perguntas sobre os dados da organização, com explicações contextualizadas.
2. **Cruzamento entre integrações:** comparar canais/fontes e identificar semelhanças, diferenças e tendências.
3. **Investigação de feedbacks:** localizar conjuntos de feedbacks por tema, sentimento, período ou fonte, resumir padrões e apontar evidências.
4. **Apoio a Reports:** ajudar a construir análises e relatórios a partir de solicitações em linguagem natural; Reports continua responsável pela exploração, organização, personalização e exportação dos relatórios.
5. **Recomendações estratégicas:** sugerir prioridades e próximos passos com justificativas baseadas nos dados disponíveis, distinguindo fatos, inferências e hipóteses.
6. **Assistência contextual nos módulos:** oferecer pontos de entrada relacionados à tela atual, como explicar uma variação no Dashboard, investigar um gráfico em Reports ou resumir feedbacks selecionados na Inbox.
7. **Experiência central própria:** manter uma área de Chat acessível pela navegação, com conversas e contexto da organização, além dos acessos contextuais distribuídos pelos módulos.

### Princípios de integração e confiabilidade da IA

- A IA deve consumir dados e capacidades autorizados já existentes, sem criar cópias inconsistentes ou fontes paralelas de verdade.
- O contexto deve respeitar organização, usuário, papel, permissões e filtros aplicáveis. Nenhuma resposta pode revelar dados de outra organização.
- Respostas analíticas devem apresentar, sempre que possível, período, fontes e evidências que sustentem as conclusões; ausência de dados deve ser comunicada, nunca preenchida com números inventados.
- A IA deve distinguir resultados observados de hipóteses ou recomendações.
- Ações que alterem dados, configurações ou estado operacional exigem confirmação explícita do usuário e validação de autorização no servidor.
- Segredos e credenciais de provedores de IA permanecem no servidor. O navegador não pode receber chaves privilegiadas.
- A implementação deverá priorizar soluções gratuitas e manter provedores/serviços pagos como opcionais, nunca como requisito obrigatório do projeto.
- Essas capacidades são objetivos de produto, não uma afirmação de que todos já estejam implementados ou suportados pelo Backend atual. Antes da Fase 5, auditar os endpoints, provedores, contratos, limites e mecanismos de segurança realmente disponíveis.

### Limites de escopo e ordem de execução

- Estas decisões **não alteram a ordem das seis fases** de Frontend e integração Full Stack já documentadas.
- Não iniciar agora a implementação do Chat de IA nem modificar o Backend consolidado para antecipar essas capacidades.
- Primeiro definir e validar a direção visual e a arquitetura de interface (Fase 1); depois implementar as interfaces e integrar os módulos gradualmente, conforme as fases existentes.
- A Fase 5 continua reservada ao Chat de IA, após a consolidação dos módulos e a auditoria do Backend de IA existente.
- Qualquer necessidade de mudança técnica deverá ser documentada como proposta, auditada e autorizada antes da implementação.

### Estado do planejamento em 12/11/2026

- Responsabilidades dos módulos e visão do AI Chat central registradas como diretrizes de produto.
- Nenhuma alteração de código de aplicação, API, schema ou configuração foi feita por causa desta seção.
- A próxima atividade é retomar a **Fase 1 — Arquitetura visual e Design System**, começando pela definição da direção visual com o usuário e, em seguida, pela auditoria da estrutura atual do Frontend para planejar as alterações.


## Fase 1 — direção visual aprovada e auditoria inicial do Frontend (12/11/2026)

### Direção visual aprovada pelo usuário

- Decisão: **A — preservar a identidade visual atual da ClarithmIA**, realizando modernização seletiva, não uma reformulação total.
- Paleta de marca a preservar: cinza, prata, preto e ciano.
- Explorar gradientes de cinza e preto em áreas selecionadas, sem descaracterizar a identidade.
- Aumentar o refinamento de detalhes em tons de cinza/prata.
- Modernizar gráficos para aparência mais fluida, limpa e contemporânea.
- Priorizar interfaces que estejam visualmente defasadas e/ou ainda não funcionem corretamente.
- Preservar componentes e módulos que já estejam no padrão visual desejado; Sources é citado pelo usuário como exemplo de interface mais atualizada, assim como pequenos blocos presentes em outras abas.
- Dashboard e Reports são apontados pelo usuário como áreas cujo conteúdo/blocos estão defasados e merecem prioridade de modernização.
- A classificação das demais áreas será confirmada por auditoria e pela avaliação do usuário; não presumir que toda a tela de um módulo precisa ser refeita.

### Auditoria inicial do código — somente leitura

Branch examinada: `test/vercel-multitenant`, commit-base `b92440c608362aa2e9dcd2f36ad05b7fd14f0a59`.

Estrutura relevante identificada:
- `src/App.tsx`: contém o componente principal do Dashboard e a composição da navegação autenticada.
- `src/components/ReportsView.tsx`: implementação dedicada da tela Reports.
- `src/components/SourcesView.tsx`: implementação dedicada de Sources.
- `src/components/InboxView.tsx`: implementação dedicada de Inbox.
- `src/index.css`: folha de estilos global extensa, atualmente com aproximadamente 117 KB.
- `src/components/AIChatView.tsx`, `WorkspaceView.tsx` e `AppNav.tsx`: componentes dedicados para Chat, Workspace e navegação.
- O projeto usa React, TypeScript, Vite e lucide-react; scripts disponíveis incluem build, lint e typecheck.

### Sinais encontrados que exigem auditoria funcional antes de redesenhar

- O Dashboard está implementado dentro de `src/App.tsx`, não em um componente isolado.
- A tela Reports usa atualmente dados apresentados por meio do objeto de traduções (`t.reports`) para métricas, séries e distribuições. Isso precisa ser distinguido de dados reais antes de qualquer decisão de interface.
- O fluxo de exportação de Reports encontrado nesta leitura altera estados de interface com temporizadores; ainda não foi comprovado que gere arquivos CSV/PDF reais. Tratar como funcionalidade pendente de validação, não como exportação concluída.
- Sources possui chamadas reais para `/api/sources` e `/api/integrations`, indicando integração com APIs no código; a auditoria desta fase ainda não validou o fluxo ponta a ponta.
- Inbox utiliza dados fornecidos por traduções no componente examinado; é necessário verificar se isso é conteúdo demonstrativo, fallback ou se existe outra fonte real conectada antes de concluir seu estado funcional.
- A existência de componentes e handlers não comprova que todas as ações estejam conectadas a dados persistidos. Cada interface deverá ser testada e classificada como funcional, parcialmente funcional, demonstrativa ou pendente.

### Próximo plano de trabalho da Fase 1

1. Completar a leitura do Dashboard, Reports, estilos associados e componentes reutilizados, mapeando o que é visual, o que é dado demonstrativo e o que está conectado a APIs.
2. Criar uma matriz por módulo/componente: manter, modernizar, corrigir funcionamento ou investigar dependência.
3. Priorizar Dashboard e Reports para proposta de atualização visual, mantendo Sources como referência de consistência visual onde o usuário já está satisfeito.
4. Identificar gráficos, bibliotecas e padrões atuais antes de escolher qualquer substituição; evitar dependências pagas e mudanças desnecessárias.
5. Apresentar ao usuário o diagnóstico e a proposta de telas/elementos antes de implementar alterações visuais.
6. Após aprovação da proposta, alterar em pequenos lotes e validar build, lint, typecheck, responsividade e Preview.

### Limites desta etapa

- Esta atualização registra a direção aprovada e resultados preliminares de leitura; não representa auditoria funcional completa.
- Nenhum arquivo de aplicação, API, migration, schema ou configuração foi alterado nesta etapa.
- Nenhuma mudança foi feita em `main` ou nos projetos Supabase.
- O Dashboard, Reports e qualquer outro módulo não devem receber dados fictícios como se fossem dados reais.


## Diagnóstico do Dashboard — auditoria de código (12/11/2026)

Escopo: leitura de `src/App.tsx` (componente Dashboard, Sidebar, SentimentChart, MetricCard e SourceRow) e estilos de `src/index.css`, na branch `test/vercel-multitenant`. Auditoria estática; não equivale a teste de navegador ou validação de dados em ambiente autenticado.

### Estrutura visual existente

O Dashboard atual já possui uma composição reconhecível e aproveitável:
- Cabeçalho com breadcrumb, idioma, busca visual, notificações e avatar/configurações.
- Saudação e ação visual para conectar uma fonte.
- Três cards de KPI: feedback processado, satisfação e alertas críticos.
- Painel de análise de sentimentos com legenda, seletor de período e gráfico de linhas.
- Painel de conectividade com total de fontes e lista de origens.
- Painel de AI Insights com prioridade, horário, resumo e indicador.
- Navegação lateral em telas maiores e navegação móvel dedicada.

A recomendação é preservar essa hierarquia como base, sem reconstruir o Dashboard do zero.

### Achados funcionais confirmados no código

1. **KPIs demonstrativos:** os valores `12,842`, `84.6` e `07` estão definidos diretamente no JSX. Não foi identificada, no componente Dashboard examinado, consulta que os alimente com dados reais.
2. **Gráfico demonstrativo:** `SentimentChart` utiliza caminhos SVG e coordenadas fixas. Não recebe séries de dados como propriedades.
3. **Filtro de período incompleto:** o estado `range` é atualizado pelo seletor, mas não é consumido pelo gráfico nem altera os indicadores. Portanto, a seleção não recalcula a visualização.
4. **Fontes demonstrativas:** o total `08`, os volumes individuais e as cores/status são definidos no componente. Os nomes vêm de `t.dashboard.sourceNames`. Não foi identificada consulta a API no componente Dashboard para obter essas métricas.
5. **Insights demonstrativos:** títulos e descrições vêm de `t.dashboard.insightTitles` e `insightTexts`; prioridade, horário, variação e tags também são montados localmente. Não há evidência de que sejam insights calculados por IA ou derivados de feedbacks reais.
6. **Ações sem implementação identificada no JSX:** botão de conectar fonte, menu de opções de fontes, ver todas as fontes, ver todos os insights e botões individuais dos insights não possuem handlers associados no trecho analisado.
7. **Busca e notificações:** os controles aparecem visualmente no cabeçalho, mas não possuem fluxo de busca ou notificações associado no JSX examinado.
8. **Navegação:** Dashboard, Inbox, Sources, Reports e AI Chat são alternados pelo estado `active`. O Dashboard é renderizado no ramo final da condição, após os módulos especializados.
9. **Dados de usuário/workspace:** o nome do workspace e informações básicas da conta são passados ao layout, mas isso não significa que os KPIs estejam vinculados ao workspace.

### Achados visuais e de experiência

- A hierarquia de informação é clara, mas os KPIs e painéis podem receber acabamento mais contemporâneo, com gradientes sutis de preto/cinza, bordas e superfícies em prata/cinza e ciano reservado para destaque.
- O gráfico atual tem aparência ilustrativa e precisa evoluir para uma visualização alimentada por séries reais, com eixos, legenda, estados vazios e tooltip acessível.
- O painel de fontes deve mostrar estado real por integração e permitir navegar para Sources.
- Os insights devem apresentar evidências e encaminhar para a Inbox/Reports ou Chat contextual, em vez de exibir tendências fixas sem origem verificável.
- Preservar o layout base e modernizar os cards, gráficos, tipografia, espaçamento e estados interativos em lotes pequenos.
- Os estilos de responsividade existentes em `src/index.css` incluem regras para telas estreitas, mas a experiência precisa ser validada visualmente no Preview, especialmente navegação móvel, gráficos e densidade dos cards. A leitura do CSS não comprova comportamento correto em todos os dispositivos.

### Proposta de classificação

| Elemento | Decisão recomendada |
|---|---|
| Cabeçalho e saudação | Manter estrutura; revisar ações e refinamento |
| KPI cards | Modernizar e conectar a métricas reais |
| Gráfico de sentimento | Modernizar e conectar a séries reais; filtro funcional |
| Painel de fontes | Preservar conceito; substituir valores fixos por estado real |
| AI Insights | Preservar conceito; definir origem/evidência e navegação |
| Busca/notificações | Implementar somente após definir escopo e endpoints disponíveis |
| Ação conectar fonte | Reutilizar fluxo já existente em Sources, se compatível |
| Responsividade | Validar em Preview e corrigir problemas encontrados |

### Ordem sugerida de correção

1. Auditar APIs, serviços e contratos existentes para identificar quais métricas do Dashboard podem ser obtidas sem alterar o Backend.
2. Definir estados de carregamento, erro, ausência de integrações e ausência de feedbacks.
3. Conectar KPIs e fontes a dados autorizados da organização; não usar números de demonstração como se fossem reais.
4. Fazer o filtro de período alterar efetivamente as consultas/séries.
5. Modernizar os gráficos e cards mantendo a paleta cinza, prata, preto e ciano.
6. Ligar ações de navegação aos módulos correspondentes e reaproveitar fluxos existentes.
7. Validar build, lint, typecheck, responsividade e comportamento real no Preview.

### Limitações da auditoria

- Não foi executado cadastro/login nem navegação autenticada no Preview nesta auditoria.
- Não foram testados os fluxos com dados reais de uma organização.
- Não foi concluído o mapeamento de todos os endpoints disponíveis para KPIs e insights.
- A ausência de uma chamada no componente Dashboard não prova que não exista um endpoint ou serviço reutilizável em outro arquivo; isso será objeto da próxima auditoria de serviços/API.
- Nenhuma alteração de código de aplicação foi realizada.


## Auditoria de APIs, serviços e Supabase para alimentar o Dashboard (12/11/2026)

Escopo: branch `test/vercel-multitenant`; leitura dos handlers `server/functions/sources.ts` e `server/functions/integrations.ts`, serviços `server/lib/integrations.ts`, `server/lib/sink.ts`, `server/lib/ai.ts`, `server/lib/sync.ts`, autenticação, migrations e schema do Supabase de teste `gzxvyfhaxeyurdkqdvwm`. Foram feitas consultas SQL somente de leitura e consulta dos advisors. Nenhuma migration, dado, API ou configuração foi alterada.

### Resultado executivo

- O Backend já possui persistência multi-tenant de feedbacks analisados e metadados de integrações, suficientes como base para construir KPIs, distribuição de sentimento, urgência, tendências temporais e resumo de fontes.
- **Não foi identificado endpoint de analytics/dashboard pronto** nem consulta agregada dedicada para entregar esses indicadores ao Frontend. O Dashboard não deve tentar montar uma análise completa no browser por meio de downloads indiscriminados de feedback.
- A camada de ingestão grava feedbacks em `public.feedback` com `organization_id`, sentimento, score, categoria, tópicos, urgência, confiança, resumo e timestamps.
- A estrutura do banco está preparada, mas o banco de teste consultado está sem feedbacks, fontes e integrações persistidos. Portanto, ainda não há dados reais para validar os números do Dashboard neste ambiente.

### Serviços e endpoints existentes

**`GET /api/sources`**
- Autentica o usuário e resolve sua organização.
- Em modo persistente, lê `public.sources` filtrando por `organization_id` e retorna contagem de feedbacks, status, conexão, última sincronização e metadados sanitizados.
- Em modo sem persistência, pode retornar `DEFAULT_CATALOG` com fontes e contagens demonstrativas. O Frontend deve verificar `persistedTo` e não apresentar esse catálogo como dado real.
- `POST` e `PATCH` permitem criar/atualizar e desconectar registros de `sources`. Desconectar preserva o histórico de feedbacks.
- A tabela `sources` é uma representação de catálogo/estado da UI e não deve ser confundida com `organization_integrations`, que guarda integrações gerenciadas e credenciais associadas.

**`GET /api/integrations`**
- Lista integrações da organização autenticada; também permite obter uma integração por ID.
- O serviço consulta `organization_integrations` com filtro de organização e sanitiza configurações.
- A gestão de integrações é restrita a admin/editor; segredos são criptografados no servidor e armazenados separadamente.
- Este endpoint fornece estado/configuração de integrações, não volume analítico de feedback por integração.

**Ingestão e persistência de feedback**
- `server/lib/sink.ts` persiste em `public.feedback`, com upsert por `organization_id,dedupe_key`.
- Os campos persistidos incluem origem/canal, texto e metadados do feedback, data de criação/recebimento, rótulo e score de sentimento, categoria, tópicos, score/nível/motivos de urgência, confiança, resumo e modelo de análise.
- A persistência exige `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`; a chave privilegiada fica no servidor.
- Os conectores Zendesk e X e o webhook chamam a pipeline de análise e persistência. A cobertura efetiva de provedores e suas condições de execução deve ser verificada separadamente antes de prometer todas as fontes da UI como conectores operacionais.

**Análise de IA existente**
- `server/lib/ai.ts` identifica-se expressamente como um substituto determinístico/simulado para uma pipeline real de IA.
- Usa léxico bilíngue PT/EN e regras para sentimento, categoria, urgência, confiança e resumo; modelo identificado como `clarithmia-sim-1`.
- Assim, os campos de análise já podem alimentar gráficos e filtros, mas não devem ser descritos como resultados de um LLM ou como AI Insights estratégicos gerados por IA avançada.

**Histórico de sincronização**
- `server/lib/sync.ts` constrói relatórios de execução e emite eventos estruturados de log com contagens, duração, erros, avisos, cursor e rate limit.
- A tabela `public.integration_sync_runs` existe no schema, mas não foi encontrada, nesta leitura, evidência de que `startSync` persista seus relatórios nessa tabela. Não assumir histórico consultável até confirmar uma gravação.
- A tabela estava vazia no banco de teste.

### Schema e estado observado do Supabase de teste

Tabelas relevantes confirmadas:
- `public.feedback`: possui organização, origem/canal, datas, sentimento, score, categoria, tópicos, urgência, confiança e resumo.
- `public.sources`: estado operacional, conexão, contagem, última sincronização e metadados por organização.
- `public.organization_integrations`: provedor, nome, estado, configuração e última sincronização por organização.
- `public.integration_secrets`: segredos criptografados separados.
- `public.integration_sync_runs`: estrutura para execuções de sincronização.
- `public.organizations` e `public.organization_members`: tenancy e papéis.

Contagens consultadas no projeto de teste `gzxvyfhaxeyurdkqdvwm` em 12/11/2026:
- `feedback`: 0 registros.
- `sources`: 0 registros.
- `organization_integrations`: 0 registros.
- `integration_sync_runs`: 0 registros.
- `organizations`: 4 registros.
- `organization_members`: 2 registros.

Esses números são um retrato do banco de teste no momento da consulta, não estatísticas do produto nem do projeto Supabase principal.

### Métricas que podem ser derivadas sem mudar o modelo de dados

Com consultas agregadas filtradas obrigatoriamente pela organização autenticada e pelo intervalo solicitado, o schema atual permite calcular:

- Total de feedbacks: contagem de `feedback.id`.
- Distribuição positiva/neutra/negativa: contagem por `sentiment_label`.
- Tendência temporal: contagem agrupada por dia/semana usando `created_at`.
- Alertas críticos/altos: contagem por `urgency_level`.
- Temas/categorias: agrupamento por `category` e análise de `topics`.
- Fontes/canais: agrupamento por `source` e/ou `channel`.
- Desempenho operacional das integrações: estado e `last_sync_at` de `organization_integrations` e/ou `sources`.

**Limites semânticos:** o schema não contém um campo explícito de NPS nem um indicador validado de “satisfação geral” equivalente a NPS. Média de `sentiment_score`, percentual de feedback positivo e média de `rating` são métricas distintas e devem ser rotuladas corretamente. Também não há campo de impacto financeiro/negócio validado. Não apresentar esses indicadores como se existissem.

### Segurança e advisors observados no Supabase de teste

RLS está habilitado nas tabelas públicas examinadas. As políticas observadas incluem leitura de feedback por membros da organização e leitura de integrações/execuções. `integration_secrets` não possui política RLS, o que é compatível com a intenção de acesso exclusivo pelo backend/service role, mas requer manter a tabela fora do alcance de clientes e validar grants/exposição do Data API.

Os advisors de segurança retornaram:
1. INFO `rls_enabled_no_policy`: `public.integration_secrets` tem RLS sem política. Revisar grants e exposição; não criar política ampla para resolver o aviso.
2. WARN `authenticated_security_definer_function_executable`: `public.provision_organization(text,text)` é SECURITY DEFINER e executável por authenticated. Confirmar que a exposição é intencional, pois a função valida `auth.uid()` e faz provisionamento atômico; se o fluxo permitir, restringir ainda mais a superfície.
3. WARN `auth_leaked_password_protection`: proteção contra senhas comprometidas está desabilitada.

Advisors de performance listaram 11 índices ainda não utilizados, incluindo índices de feedback, sources, secrets e sync runs. Como o banco está sem feedbacks e integrações, isso pode refletir ausência de carga; não remover índices nesta fase sem tráfego representativo e plano de consulta.

### Lacunas e riscos para o Dashboard

1. Não existe API agregada pronta de Dashboard/analytics identificada nesta auditoria.
2. O Frontend não deve buscar todos os feedbacks para calcular os KPIs localmente; isso escala mal e aumenta exposição/complexidade.
3. O caminho recomendado é uma API server-side de leitura analítica, com autenticação, organização derivada da sessão, filtros validados e agregações no banco. Antes de criá-la, revisar helpers e contratos de autenticação existentes e avaliar se uma view/RPC segura ou consultas PostgREST server-side são suficientes.
4. Não há histórico de sync persistido comprovado, então não alimentar tendências operacionais com dados de logs efêmeros.
5. A análise de sentimento/categoria/urgência existe, mas é heurística simulada; Insights estratégicos reais ficam fora do que o serviço atual comprova.
6. O catálogo de Sources pode usar dados demonstrativos quando a persistência não está configurada; o Dashboard deve tratar `persistedTo='none'` explicitamente.
7. O banco de teste está vazio nas tabelas analíticas, então será necessário validar estados vazios e, posteriormente, realizar teste controlado de ingestão com dados sintéticos claramente identificados, sem misturá-los a métricas de produção.

### Próxima implementação recomendada — ainda sujeita a aprovação

- Primeiro desenhar o contrato mínimo da API de resumo do Dashboard: intervalo, filtros opcionais de fonte/canal e resposta com KPIs, série temporal, sentimento, urgência e resumo de fontes.
- Definir exatamente a semântica dos KPIs (feedback total, % positivo, média de rating se houver, alertas críticos) e evitar chamar sentimento de NPS.
- Reaproveitar autenticação e isolamento por organização existentes; organização nunca deve ser confiada a um organization_id arbitrário enviado pelo browser.
- Implementar agregações no servidor/banco, sem expor service role ao frontend e sem baixar a tabela completa.
- Somente depois conectar os componentes visuais e validar com registros de teste.
- Tratar histórico de sincronização e AI Insights como escopos separados, pois a persistência e a inteligência estratégica ainda não estão comprovadas.

### Limites e preservação

- Auditoria somente de leitura; nenhuma migration, SQL DDL/DML, API ou configuração foi alterada.
- Nenhuma alteração no projeto Supabase principal `tawvmtfqvcniaoqovpzq`.
- Nenhuma alteração em `main` ou merge.
- A próxima etapa é apresentar o contrato de dados proposto e obter aprovação antes de implementar qualquer API.


## Fase Banco do Dashboard — primeira entrega (12/11/2026)

### Indicadores oficiais aprovados

O usuário aprovou o conjunto inicial do Dashboard:
- Total de feedbacks recebidos.
- Percentual de sentimento positivo.
- Distribuição positiva, neutra e negativa.
- Feedbacks críticos e de alta urgência.
- Evolução do volume de feedbacks.
- Integrações conectadas e estado de sincronização.

Semântica:
- Percentual positivo = feedbacks com `sentiment_label='positive'` / total de feedbacks no período. Não é NPS nem nota média de satisfação.
- Alta urgência = níveis `high` e `critical`; críticos = somente `critical`.
- A série temporal é agrupada por dia em UTC.
- Status de integração vem de `organization_integrations`; detalhes da última sincronização são retornados quando houver registros em `integration_sync_runs`.
- Nenhum dado demonstrativo deve ser apresentado como real.

### Primeira entrega do banco

Foi criada e aplicada no Supabase de teste `gzxvyfhaxeyurdkqdvwm` a migration:
- Arquivo: `supabase/migrations/20261112080700_dashboard_analytics_rpc.sql`
- Nome registrado no histórico remoto: `dashboard_analytics_rpc`
- Versão registrada: `20261112111104`
- Commit da migration no GitHub, branch `test/vercel-multitenant`: `654e28930bb6c3832dbd7dfa4212a593b2ba6cd4`

A migration cria a função RPC `public.dashboard_analytics(p_organization_id text, p_from timestamptz, p_to timestamptz, p_source text default null)`, que retorna JSON com:
- Período e filtro aplicado.
- KPIs: total, percentual positivo, alta urgência e críticos.
- Distribuição de sentimentos.
- Série diária com total e contagens por sentimento.
- Resumo e itens das integrações, incluindo status e metadados da última execução de sincronização.

### Segurança implementada e verificada

- Função configurada como `SECURITY INVOKER`, preservando as políticas RLS das tabelas consultadas.
- Exige usuário autenticado e membership explícito na organização solicitada.
- Rejeita período nulo/invertido e limita consultas a no máximo 366 dias.
- Filtro opcional de fonte é aplicado aos feedbacks.
- Revogado EXECUTE de `PUBLIC` e `anon`; concedido a `authenticated`.
- Verificação no banco confirmou: `prosecdef=false`, authenticated EXECUTE=true, anon EXECUTE=false.
- A função não recebe nem expõe service role.

### Limites desta entrega

- A migration foi aplicada apenas no Supabase de teste; o projeto Supabase principal permanece intocado.
- O banco de teste continua sem registros de feedbacks e integrações, então não foi possível validar valores agregados com dados reais.
- A execução da função sob sessão JWT de usuário membro e não membro ainda precisa de teste de integração autenticado. A inspeção de privilégios e da função não substitui esse teste.
- A migration cria o read model no banco; **a API HTTP da Vercel e a integração do Frontend ainda não foram implementadas**.
- A série usa UTC explicitamente. Se o Dashboard precisar exibir agrupamento por fuso local do workspace, isso será uma decisão futura e deverá alterar contrato/testes.
- O retorno das integrações não é filtrado pelo intervalo analítico; ele representa o estado atual das integrações da organização, independentemente do período de feedback.

### Próximas etapas da Fase Banco/API

1. Fazer teste autenticado com usuário membro e tentativa de acesso a organização alheia.
2. Testar período inválido, limite de 366 dias e filtro por fonte.
3. Definir o fuso horário de exibição e a política de limites do gráfico.
4. Criar endpoint server-side autenticado na Vercel que invoque a RPC com a sessão do usuário, sem expor service role ao browser.
5. Conectar o Dashboard e validar estados vazios, carregamento, erro e dados reais controlados.
6. Só depois avançar para modernização visual e validação de Preview.

### Escopo preservado

- Alterada somente a branch `test/vercel-multitenant` no GitHub.
- Alterado somente o Supabase de teste `gzxvyfhaxeyurdkqdvwm`.
- Nenhuma alteração em `main`, no Supabase principal, em migrations anteriores ou em dados existentes.


### Validação inicial da RPC (12/11/2026)

- A chamada foi executada em transação com role `authenticated` e claim JWT de um membro admin da organização de teste; retornou o JSON esperado com 30 dias, série diária preenchida com zeros, sentimento zerado e integrações vazias. A transação foi revertida; nenhum dado foi escrito.
- Uma tentativa de consultar outra organização usando o mesmo usuário foi rejeitada com SQLSTATE `42501` (`Not authorized for this organization`). Isso confirma a barreira de associação no teste de sessão autenticada.
- Os grants foram confirmados novamente: `authenticated` pode executar; `anon` não pode.
- A série diária com zero valores é o comportamento atual quando não existem feedbacks no período. `positive_percent` retorna `null` quando o denominador é zero, evitando apresentar 0% como uma taxa calculada.

### Alinhamento do nome local com o histórico remoto

O Supabase registrou a migration como versão `20261112111104`. Para evitar divergência em futuras operações de `supabase db push`, o arquivo local foi renomeado na branch de teste para:
`supabase/migrations/20261112111104_dashboard_analytics_rpc.sql`.
O arquivo anterior com prefixo `20261112080700` foi removido da branch. A migration não foi reaplicada nem alterada no banco durante esse ajuste de nome.


## Comunicação do Dashboard — API HTTP implementada (12/11/2026)

### Endpoint

Foi adicionada a rota Vercel:
- `GET /api/dashboard`
- Handler: `server/functions/dashboard.ts`
- Adaptador Vercel: `api/dashboard.ts`
- Testes unitários HTTP: `tests/api/dashboard.test.ts`

Parâmetros:
- `from`: timestamp ISO-8601 com timezone, obrigatório.
- `to`: timestamp ISO-8601 com timezone, obrigatório e posterior a `from`.
- `source`: filtro opcional de fonte, até 100 caracteres.

A rota:
- Exige sessão real do Supabase; credenciais internas não são aceitas para analytics do Dashboard.
- Revalida o access token com Supabase Auth e resolve a organização/role consultando `organization_members`, por meio do helper de autenticação já existente.
- Não aceita `organization_id` do browser; deriva a organização da identidade autenticada.
- Limita a janela a 366 dias.
- Invoca `/rest/v1/rpc/dashboard_analytics` usando a anon/public key e o access token do próprio usuário. A service role não é enviada à RPC.
- Encaminha os erros pelo envelope padronizado de `createHandler` e usa `cache-control: no-store`.
- Retorna `{ ok: true, analytics: ... }`.

### Cobertura de testes adicionada

`tests/api/dashboard.test.ts` cobre:
- resposta agregada e encaminhamento do JWT do usuário;
- ausência de uso da service role na chamada RPC;
- bloqueio de organização à qual o usuário não pertence;
- exigência de sessão Supabase real;
- datas inválidas, intervalo invertido e janela acima de 366 dias;
- filtro opcional de fonte.

**Importante:** os testes foram adicionados ao repositório, mas ainda não foram executados em ambiente de CI/checkout nesta sessão. Não declarar typecheck/build/teste aprovados até execução efetiva.

### Commits na branch `test/vercel-multitenant`

- Handler: `d5164cb9ff8d799c3d5470ca6d5d54a265309369`
- Rota Vercel: `6ebba03ba24785f0839cfbde01fa4872ff2faf36`
- Testes: `9bc67d200c0f1f97954afc10f958598acfebdf32`
- Correção das expressões regulares de validação: `5726eb94d5a1821c006f60cf9d4768459ca739cd`

### Preview

A Vercel recebeu deployments para os commits da branch `test/vercel-multitenant`. No momento da consulta, o deployment correspondente ao commit `5726eb94d5a1821c006f60cf9d4768459ca739cd` estava em estado `QUEUED`; portanto, ainda não há confirmação de build READY nem de teste HTTP no Preview.

### Próxima validação obrigatória

1. Aguardar o deployment da última revisão concluir.
2. Inspecionar build logs e confirmar que o bundle das funções serverless inclui `server/**/*.ts`.
3. Executar `npm run typecheck:api`, `npm run test:api` e `npm run build` no ambiente de CI/checkout.
4. Testar `GET /api/dashboard` com sessão autenticada real, confirmando resposta 200 e payload analítico; testar também sem token (401) e organização não autorizada (403).
5. Só então declarar a comunicação Supabase → API → Frontend validada e conectar os componentes do Dashboard.

### Escopo preservado

Somente a branch `test/vercel-multitenant` foi alterada. Nenhuma mudança no Supabase principal, em `main`, ou merge foi realizado.


## Dashboard — primeira conexão do Frontend (12/11/2026)

### Implementação iniciada na branch de teste

- Novo componente: `src/components/DashboardAnalytics.tsx`.
- Estilos isolados: `src/dashboard-analytics.css`.
- A rota principal do Dashboard (`active === 'main'`) foi substituída pelos indicadores vindos da API; Inbox, Sources, Reports, AI Insights, Billing e Settings foram preservados.
- O componente restaura a sessão Supabase, resolve a única organização associada ao usuário via `organization_members` e chama `GET /api/dashboard` com Bearer token, `x-organization-id` e `cache: no-store`.
- Períodos disponíveis: 7, 30 e 90 dias; o contrato envia timestamps ISO-8601 com timezone.
- Indicadores: total de feedbacks, percentual positivo, alta urgência, críticos, distribuição de sentimento, série diária UTC e saúde das integrações.
- Estados implementados: carregamento, erro com nova tentativa, ausência de feedbacks e ausência de integrações.
- Nenhum KPI fictício do antigo painel foi mantido no novo Dashboard principal. O percentual positivo continua distinto de NPS e não é apresentado quando não há denominador.
- Direção visual preservada: base preta/cinza, detalhes prateados e ciano, cartões discretos e responsividade.

### Commits da conexão Frontend

- Componente: `c14e70201f41a4ccdd714defbdbb3586afbb956c`.
- Estilos: `eb538fa03d6df5d29dd2f811befb9551809b8dfe`.
- Importação dos estilos: `172bda28ca6d6de0075be596b068bf922a428d36`.
- Ligação ao Dashboard principal: `e5eb6f3f4def0ff0cfef0e31899a9edc86c5a9f2`.

### Estado de validação

- Deployment anterior, commit `9dbcac50877e7456237ce33711c60bbb163181f4`: Vercel `READY`; logs confirmam clone da branch de teste, `vite build` concluído e deployment completado.
- O build anterior não inclui os commits do novo componente Frontend.
- O CI GitHub consultado para o commit anterior não retornou workflow runs associados.
- Testes automatizados da API ainda não foram executados nesta sessão; o build Vercel anterior apenas comprovou a compilação Vite da versão anterior.
- A leitura dos runtime logs foi bloqueada por 403 da API de observabilidade Vercel; isso não representa ausência de erros.
- Não houve teste HTTP autenticado da nova rota nem teste visual com login real nesta etapa.

### Próxima etapa obrigatória

1. Acompanhar o Preview do commit que contém a conexão Frontend e confirmar novo build `READY`.
2. Executar typecheck e testes de API/Frontend em ambiente de checkout autorizado.
3. Validar com sessão real: resposta 200, estado vazio do banco, período, e respostas 401/403.
4. Confirmar visualmente os estados de loading, error, empty e populated no Preview.
5. Só então considerar a conexão Supabase → API → Dashboard validada e iniciar a modernização visual aprofundada de Dashboard e Reports.

### Escopo preservado

Somente a branch `test/vercel-multitenant` foi alterada. Nenhum merge, mudança em `main` ou alteração no Supabase principal foi realizado.


## Refinamento dos cartões KPI do Dashboard (12/11/2026)

- Reorganizada a estrutura interna dos quatro cartões: rótulo e ícone na faixa superior, valor com hierarquia maior na base.
- Aumentado o respiro e a altura dos cartões, com borda e fundo em gradiente discreto, brilho superior sutil e acento inferior tonal.
- Cores semânticas preservadas e refinadas: ciano (volume), verde (sentimento positivo), dourado (urgência) e vermelho (críticos).
- Hover discreto, sem animações excessivas; números com algarismos tabulares para reduzir deslocamento visual.
- Responsividade mobile ajustada para a nova composição.
- Nenhum indicador, fórmula, dado ou integração alterado; mudança exclusivamente visual/estrutural dos quatro cartões.
- Commits: JSX `722112206d78b6ecd8fe343a3758ea3733ba4989`; CSS `94f2aad72dc8d3e914e75ffe75d1965c221cced7`.
- Aguardando novo deployment Preview para validação visual final.


## Direção Dark Metallic — refinamento do Dashboard (12/11/2026)

O usuário aprovou a proposta completa de refinamento visual, com a seguinte distinção obrigatória entre fundo e componentes:

- **Fundo geral do Dashboard:** gradiente escuro de preto, grafite e reflexos prateados discretos, limitado ao contêiner `.dash-analytics`. Não aplicar manchas/gradientes coloridos sobre o conteúdo.
- **Cartões KPI:** superfícies próprias em grafite metálico/preto, bordas prateadas discretas, cantos mais arredondados (16px desktop; 14px mobile), sombra e realce superior sutis.
- **Painéis:** superfícies grafite separadas do fundo, bordas arredondadas e contraste independente.
- **Cores funcionais preservadas:** ciano, verde, dourado e vermelho continuam restritos a ícones, indicadores, estados e gráficos conforme seu significado.
- **Legibilidade:** nenhum gradiente ou overlay sobre textos, números ou gráficos; nenhum glassmorphism/color wash exagerado.
- **Responsividade e acessibilidade:** ajustes mobile preservados e movimento reduzido respeitado.

Implementação CSS: commit `2aac898863fb1ed7de3fafe2b547ac7a87424e4d`, arquivo `src/dashboard-analytics.css`, branch `test/vercel-multitenant`.

Esta entrega é exclusivamente visual; não altera dados, fórmulas, APIs, autenticação ou estrutura do Dashboard. A validação final depende do novo deployment Preview e inspeção visual real.


## Experimento de fundo vertical metálico do Dashboard (12/11/2026)

- O usuário pediu para preservar integralmente o estado visual anterior antes do experimento. A versão Dark Metallic anterior permanece registrada no commit `2aac898863fb1ed7de3fafe2b547ac7a87424e4d`; restaurar esse commit/trecho de CSS se o experimento for rejeitado.
- Referência visual analisada: PDF `dashboard_4_imagens.pdf`, especialmente página 4 (Chat IA), cuja composição apresenta transição vertical suave entre topo dark e região inferior colorida.
- Novo experimento aprovado: alterar **somente o fundo geral** do Dashboard para uma transição vertical, com preto/dark no topo e grafite/cinza metálico/prata progressivamente mais claro na parte inferior.
- Não modificar cartões KPI, painéis, gráficos, textos, ícones, cores semânticas, espaçamento, bordas, tipografia ou comportamento.
- Não aplicar overlay, reflexos coloridos ou manchas sobre o conteúdo. Os elementos continuam com suas próprias superfícies e contraste.
- Implementação: somente a declaração `background` de `.dash-analytics` foi alterada no arquivo `src/dashboard-analytics.css`.
- Commit do experimento: `bfce66feb6bd6ae3049fff34ed993e4635776b90`, branch `test/vercel-multitenant`.
- O resultado depende de inspeção do Preview publicado; não considerar aprovado até comparar visualmente.


## Experimento visual — branco prateado e superfícies pretas (12/11/2026)

### Referência visual
O PDF fornecido pelo usuário (`dashboard_clarithmia_feedback.pdf`, quatro capturas) mostra:
- Dashboard com base quase preta e cartões muito escuros.
- Inbox/Feedback details com fundo preto, superfícies pretas/grafite discretas e elementos claros de alto contraste.
- Barras, botão de ação e alguns contornos em branco frio/prateado, não em branco quente/amarelado.
- Cores semânticas permanecem pontuais (ex.: vermelho para crítico, verde para positivo); não há evidência de que a superfície inteira deva receber essas cores.

A identificação de branco frio/prateado é uma leitura visual aproximada das capturas; o PDF não fornece tokens CSS ou valores hex oficiais.

### Parte 1 implementada — primeiro teste
- Fundo geral do Dashboard alterado para preto sólido (#07090b), removendo o gradiente metálico do fundo.
- Cartões KPI passam a ter superfície preta (#080a0c), sem tom cinza metálico no preenchimento.
- Bordas dos KPI usam gradiente frio branco → prata → grafite escuro, com filete superior discreto.
- Painéis e estados passam a superfícies quase pretas, com contorno branco/prateado de baixa intensidade.
- Cores semânticas de ícones e gráficos permanecem inalteradas.
- Alteração exclusivamente CSS; nenhuma API, dado, métrica ou comportamento foi alterado.
- Commit: `1560853949141dd665b475a1d504627d2f511df9` em `src/dashboard-analytics.css`, branch `test/vercel-multitenant`.

### Preservação e plano por partes
- Estado Dark Metallic anterior preservado no commit `2aac898863fb1ed7de3fafe2b547ac7a87424e4d`.
- Experimento de gradiente vertical anterior preservado no commit `bfce66feb6bd6ae3049fff34ed993e4635776b90`.
- Este teste atual é a Parte 1. Aguardar avaliação visual do usuário antes de qualquer Parte 2.
- Não fazer merge nem alterar Main ou Supabase principal.

### Dashboard visual experiment — cold silver / card option B (2026-11-12)
- KPI cards use option B: near-black fill with a restrained top-to-bottom graphite gradient and a cold-white/silver border gradient; no black stop is used in the border gradient.
- Sentiment distribution details and feedback-volume bars use solid cold white for neutral/structural elements; positive and negative semantic colors remain distinct.
- Existing card radius, layout, typography, data logic, and API behavior are unchanged.
- This is an isolated visual experiment on `test/vercel-multitenant`; no merge to main and no production Supabase changes.

### Dashboard visual refinement — remaining panels (2026-11-12)
- Extended the cold-white-dominant silver frame treatment to the remaining Dashboard panels: Sentiment distribution, Feedback volume over time, and Integration health.
- Their interiors remain solid near-black (#090b0e); the subtle graphite-to-black fill gradient remains exclusive to the four upper KPI cards.
- Empty/loading states use solid near-black interiors with the same restrained cold-silver outline. Error semantics and functional status colors remain intact.
- No layout, data, KPI formulas, API, or interaction behavior changed. Change is isolated to `src/dashboard-analytics.css` on `test/vercel-multitenant`; no merge to main.

# Reports — visual reference inherited from approved Main Dashboard (2026-11-12)

## Purpose
This section records the approved visual decisions from Main Dashboard as the design-system reference for the Reports modernization. It does not approve a Reports layout or authorize implementation changes by itself.

## Approved visual decisions to carry over
1. **Overall identity:** dark mode with predominantly black page background and black analytical surfaces.
2. **Surface hierarchy:**
   - The four upper KPI cards on Main Dashboard use the subtle graphite-to-black fill gradient (option B).
   - Analytical panels remain solid near-black. The KPI gradient is exclusive to the upper KPI cards and must not become a general panel fill.
3. **Cold White / Silver finish:**
   - Borders use a cold-white-dominant gradient with metallic silver as a complement.
   - Black is excluded from the border gradient.
   - Use restrained highlights, fine outlines, and subtle separators rather than bright metallic effects.
4. **Cards and panels:** rounded corners, thin silver-white outlines, restrained shadows, clear separation, and consistent spacing.
5. **Typography and hierarchy:** cold white for titles and key values; light silver/gray for secondary descriptions, labels, and metadata; prominent numerical values; compact, understated labels.
6. **Semantic colors remain functional:** cyan for informational/interactive accents, green for positive states, gold for urgency/attention, and red for critical/negative states. These must not be replaced by neutral silver.
7. **Charts:** neutral structural details may use solid cold white; separators and axes use restrained silver/white; semantic series retain their meaningful colors; dates, axes, and legends must remain legible against black surfaces.
8. **Consistency without cloning:** Reports should inherit the Dashboard's visual language, not automatically copy its page composition or component purposes.

## Reports-specific decisions still open
The following are not approved by this record and require product/design discussion before implementation: Reports KPI definitions, report-specific filters and comparison controls, chart composition, export workflow, and the final arrangement of panels.

## Guardrail
This is a documentation-only record on `test/vercel-multitenant`. It does not authorize a Reports code change, a merge to main, or changes to the primary Supabase project.

# Product strategy — full capabilities first, plan segmentation later (2026-11-12)

## Strategic decision
Build and validate the ClarithmIA product capabilities comprehensively before deciding which capabilities belong in which future paid plans. Do not prematurely omit, cripple, or architect features solely because a future pricing tier has not yet been defined. Plan segmentation is a later product/business phase, after the functionality, data model, value, operating costs, and dependencies are understood.

This decision does not authorize adopting paid infrastructure or paid third-party services as implementation requirements. Continue respecting the project's cost-zero development constraint; optional paid capabilities may be documented as optional, never as essential dependencies without explicit approval.

## Product architecture principles for future monetization
- Keep core business logic and domain capabilities independent from pricing and subscription checks.
- Avoid scattering plan-name or plan-limit conditionals through UI components, APIs, database logic, and background jobs.
- When monetization is introduced, centralize feature entitlements and plan limits behind a clear authorization/entitlement layer, with server-side enforcement. UI visibility alone is not security.
- Define capabilities and usage dimensions first (e.g. report types, export formats, history depth, comparison features, team workflows, volume limits); decide plan allocation only after product value and cost are assessed.
- Preserve a complete internal capability model so future tiers can enable/limit capabilities by configuration rather than requiring rewrites.
- Do not promise or display a paid-only feature as operational before it is implemented, tested, and its entitlement behavior is validated.
- Keep development and testing possible without paid subscriptions, paid vendor plans, or unavailable premium infrastructure.

## Reports metrics retained for product planning

### NPS (Net Promoter Score)
- Keep NPS in the product roadmap; do not discard it.
- NPS must come from genuine responses to a recommendation question on a 0–10 scale, with promoter (9–10), passive (7–8), and detractor (0–6) classification.
- Calculate NPS as percentage of promoters minus percentage of detractors. Do not infer NPS from AI sentiment or ordinary positive-feedback percentage.
- Inbox may expose the individual response and its context; Reports may aggregate NPS, show historical movement, and compare periods.
- Before presenting NPS as a real metric, implement and validate the response source, sample size/context, calculation, and missing-data behavior.

### Bug / issue resolution
- Keep issue-resolution analytics in the product roadmap; do not discard them.
- Inbox is the operational origin: a feedback can lead to a ticket/issue, assignment, escalation, customer reply, roadmap action, and subsequent status changes where those workflows are genuinely implemented.
- Reports may measure resolved rate, time to resolution, open backlog, reopened issues, and historical resolution trends.
- A critical feedback is not automatically a confirmed bug; a created ticket is not automatically resolved.
- Reliable metrics require persisted issue/ticket identity, lifecycle status, ownership, and event timestamps. Define denominator, time window, reopened/cancelled handling, and resolution criteria before implementing formulas.

## Cross-product responsibility model
- **Inbox:** individual feedback investigation and operational handling; source of ticket/issue lifecycle events when supported.
- **Main Dashboard:** current operational overview (feedback volume, sentiment, urgency, critical items, integrations).
- **Reports:** historical, comparative, and strategic analysis (NPS when genuine survey data exists; issue-resolution outcomes when lifecycle data exists; trends and exports).
- Shared filters or metrics may exist where useful, but each page must have a distinct job. Do not duplicate Dashboard cards in Reports without adding historical/comparative value.

## Monetization sequencing
1. Build complete useful capabilities with reliable data and clear semantics.
2. Validate user workflows, quality, security, and operational cost.
3. Identify feature value, usage dimensions, and cost drivers.
4. Propose future plans and map centralized entitlements/limits to plans.
5. Implement and test plan enforcement only after the plan strategy is explicitly approved.

## Status
This is a product and architecture planning decision, not approval to implement billing, subscriptions, paid integrations, or feature restrictions now. Work remains on `test/vercel-multitenant`; no merge to main and no primary Supabase changes are authorized by this note.

# X connector naming and migration (2026-11-12)

## Naming decision
The product-facing and codebase canonical platform name is **X** only. Avoid the former platform brand spelling in UI copy, identifiers, source/channel values, API route names, environment variable names, tests, and current documentation.

## Completed on `test/vercel-multitenant`
- Renamed the API route to `/api/connectors/x` and handler to `server/functions/connectors-x.ts`.
- Removed the former route and handler files.
- Renamed normalization types/functions to `XPostV2`, `XUserV2`, and `normalizeXPost`.
- Canonical persisted `source` and `channel` values for newly normalized records are `x`.
- Updated Inbox channel typing, filters, labels, sample records, and integration verification endpoint.
- Renamed server environment variables to `X_BEARER_TOKEN`, `X_USER_ID`, `X_USERNAME`, and `X_API_BASE`.
- Updated API and Vercel route tests, environment example, and security documentation.
- Removed obsolete social-card metadata that contained the former brand name.

## Data and deployment considerations
- The test Supabase project was queried read-only; no rows were found in feedback or organization integration tables at the time of this migration, so no data rewrite was required there.
- The primary Supabase project was not queried or modified. Existing production records, if any, require a separately approved and carefully scoped data migration from legacy source/channel values to `x`.
- Before deploying, configure the Vercel server environment with the new `X_*` variable names. The code no longer reads the former variable names. Never place bearer tokens in frontend-exposed variables.
- The X connector still has a separate multi-tenant integration correction pending: replace global environment-based credential/organization selection with the authenticated organization's stored integration and encrypted credentials. Do not treat the rename as completion of that security correction.
- Automated tests/build have not yet been executed in this editing environment; successful GitHub file writes are not test evidence.

## Next correction stages
1. Make X execution resolve the authenticated organization and its own integration credentials; remove default-organization routing.
2. Persist sync runs and update integration sync status.
3. Add tests for tenant isolation, dry-run behavior, persistence, and failure handling.

## X connector — tenant-scoped credentials (correction stage 2, 2026-11-12)

- X connector execution now authenticates through `requireSourcesAuth`, resolves the integration using the authenticated `orgId`, and rejects integration IDs that do not belong to that organization or are not provider `x`.
- The bearer token is retrieved from `integration_secrets` through `getIntegrationSecret(orgId, integrationId, 'bearer_token')`; it is encrypted at rest using the existing integration-secret mechanism.
- Feedback persistence now explicitly uses `identity.orgId`; the connector no longer selects a destination organization from `DEFAULT_ORGANIZATION_ID`.
- X connection UI now asks for the account ID and bearer token, creates an organization-owned integration, and performs a dry-run verification using the authenticated session and integration ID.
- `bearer_token` is now an accepted encrypted integration-secret type.
- Account ID is supplied as the integration's `external_account_id`; it is not accepted from arbitrary connector request parameters.

### Validation status and remaining work
- GitHub file writes completed on `test/vercel-multitenant`.
- Automated tests, typecheck, and build have not yet been executed. Existing X connector tests still need to be adapted to the new Supabase user-session + organization membership + integration-secret flow before test results can be considered valid.
- End-to-end UI verification remains pending. A failed dry-run after integration creation may leave a disconnected integration record; cleanup/rollback handling should be added and tested.
- Confirm the X API app-only bearer token has access to the configured account's mentions endpoint and that the supplied account ID belongs to the intended X account.
- No Supabase project was modified, no secrets were read from production, and no merge to main was performed.

## X connector — Etapa 2.1 e rollback de conexão (2026-11-12)

### Testes automatizados atualizados
- Substituídos os testes legados do conector X que dependiam de `INTERNAL_API_KEY`, `X_BEARER_TOKEN`, `X_USER_ID` e `X_USERNAME` globais.
- Novo mock de autenticação valida sessão Supabase e membership; integração e segredo são carregados com escopo de organização.
- Cobertos: leitura da integração e descriptografia do Bearer Token do tenant; operação independente de uma segunda organização; rejeição de ID pertencente a outro tenant antes de ler segredo ou chamar a API X; rejeição de sessão/ID inválidos; validação do account ID; dry-run sem persistência; persistência com `organization_id` autenticado.
- A suíte permanece em `tests/api/api.test.ts`; execução ainda pendente em ambiente Node 22 com dependências instaladas.

### Rollback da criação da integração X
- A interface mantém o ID da integração recém-criada como pendente durante a verificação.
- Se o dry-run falhar, a Source não puder ser registrada ou ocorrer exceção/aborto, a interface tenta excluir a integração via `DELETE /api/integrations?id=...`, usando a sessão autenticada.
- A tentativa de limpeza usa uma requisição independente do AbortController da verificação, para que um cancelamento não impeça o rollback.
- O erro original continua sendo apresentado; falha de limpeza é best-effort e não mascara a causa inicial.
- O estado pendente só é liberado após a verificação e o registro da Source concluírem com sucesso.

### Commits desta etapa
- `d741baf31bb25d683c87624d5ea0422c5c46d597` — testes do fluxo tenant-scoped.
- `a013a90e283c78e27509b0e73fbd733cc3dc60de` — mock de persistência observável nos testes.
- `f9d00d0bd37ddef458f9fad5172dac3e39c93bdd` — rollback de integração incompleta.
- `78f49d81a1c0b487f189a0c5aade51382c70d82f` — rollback independente de requisição abortada.
- `684e2d0f0de8f0a64fad9309b15c261e1eb604ef` — cobertura de uma segunda organização.

### Validação e limites
- Vercel Preview foi acionado para os commits da branch; os deployments mais recentes ainda estavam em fila/build no momento deste registro.
- Preview Vercel não substitui a execução de `npm run test:api`, `npm run typecheck:api`, `npm run typecheck:tests`, `npm run typecheck` e `npm run build`.
- Nenhum teste de runtime foi declarado aprovado nesta etapa. A próxima ação é executar a suíte completa e corrigir eventuais falhas antes de avançar para persistência de `integration_sync_runs`.
- Nenhuma migration, alteração de dados Supabase, leitura de segredo de produção ou merge para `main` foi realizada.

## X connector — Etapa 3: persistência do ciclo de sincronização (2026-11-12)

- Cada execução não simulada cria um registro em `integration_sync_runs` com UUID da execução, integração, organização autenticada e horário inicial.
- Ao concluir, atualiza o registro com estado, horário final, contagens, erro sanitizado e metadados operacionais; em seguida atualiza o estado e `last_sync_at` da integração.
- Todas as operações de criação/finalização e atualização da integração são filtradas simultaneamente por `organization_id` e `integration_id`; o ID do run também é validado na finalização.
- Falhas do provedor ou da persistência tentam finalizar a execução como `failed` e marcar a integração como `error`. Falha secundária ao registrar a finalização é logada sem mascarar o erro original.
- `dryRun=true` não cria registros, não atualiza estado da integração e não persiste feedbacks.
- Testes adicionados para execução bem-sucedida, falha do provedor, isolamento por organização e ausência de escrita em dry-run.
- Commits: `1135512` (helpers tenant-scoped), `7854ede` (integração no conector X), `0dfc621` (testes de ciclo), `2512e66` e `2c02f1d` (ajuste da asserção de erro), `3e0e3c6` (preservação de respostas parciais do provedor).
- Não foi criada nem aplicada migration: a tabela `integration_sync_runs` já existe na migration `20261104142459_integration_foundation.sql`. Nenhum banco foi alterado.
- Validação de runtime ainda pendente: os commits e testes foram gravados no GitHub, mas não houve execução local de `npm ci`, `npm run test:api`, typechecks, lint ou build nesta sessão.

## X connector — Etapa 4: histórico de sincronizações por organização (2026-11-12)

- A API de integrações agora aceita `GET /api/integrations?syncRuns=true&id=<integrationId>` para consultar o histórico da integração.
- A consulta exige sessão Supabase válida e primeiro confirma que a integração pertence à organização autenticada; somente depois lê os runs.
- A listagem filtra por `organization_id` e `integration_id`, ordena por início decrescente e usa paginação limitada (`limit` entre 1 e 100; `offset` até 1.000.000).
- A resposta expõe apenas ID, estado, horários, contagens e erro sanitizado; não expõe segredos nem metadados arbitrários.
- A leitura é permitida a membros autenticados da organização, sem exigir papel de admin/editor; operações de escrita continuam sujeitas ao controle de função existente.
- Testes adicionados para paginação, tenant scoping, bloqueio de integração de outra organização e limites de parâmetros.
- Commits: `74f9bdb` (consulta paginada), `60a0364` (endpoint autenticado), `19a43e5` e `4b5aca8` (testes).
- Nenhuma migration, alteração de banco, frontend, merge ou mudança em produção foi realizada nesta etapa.
- Ajuste adicional em `65d37d0`: o estado persistido da execução passa a derivar do relatório final do tracker (`success`, `partial` ou `failed`), incluindo warnings/erros registrados, em vez de inferir sucesso apenas pelas contagens. 
- Validação automatizada ainda pendente; Preview Vercel e status de CI devem ser associados ao SHA final antes de declarar a etapa aprovada.


# CI and branch audit correction (2026-11-12)

## Authoritative repository state
- Pull request #14 ("Consolidar Backend: hardening das APIs e validação final") was merged into `main` on 2026-11-11 at 19:24:24 UTC. Merge commit: `a0d31abde0a40581b31e7e01733b3e8708863dcc`. Any earlier statement in this document saying that this consolidation was not merged is historical and superseded by this record.
- At the audit on 2026-11-12, `main` pointed to `a0d31abde0a40581b31e7e01733b3e8708863dcc`; `test/vercel-multitenant` pointed to `774a0d26221574f8fe59d4176d6515193ae2f90e`. The branches had diverged: test was 86 commits ahead and 2 behind main. Do not merge, rebase, reset, or force-update either branch without a separate review and explicit authorization.

## Workflow observability
- The repository Actions API endpoint `GET /repos/clarithmia-Saa/ClarithmIA-/actions/runs?branch=test%2Fvercel-multitenant&per_page=100` is the authoritative way to list branch runs, including `push` and `deployment_status` events. Filter each returned run by its full `head_sha`; inspect its jobs at `GET /repos/clarithmia-Saa/ClarithmIA-/actions/runs/{run_id}/jobs`.
- The connected helper `fetch_commit_workflow_runs` is not authoritative for absence: it filters to pull-request-triggered runs and only returns the first page. An empty result must never be interpreted as proof that no workflow ran.
- For release validation, require the CI run and Preview HTTP run to have the exact same full 40-character SHA as the branch HEAD. A READY Preview alone is not proof that CI passed.

## Evidence on the audited HEAD before this correction
- HEAD: `774a0d26221574f8fe59d4176d6515193ae2f90e` (`docs(x): record tracker-derived sync status correction`).
- CI run #43269944353 failed at `npm run lint`; subsequent typechecks, tests, and build were skipped. The lint errors were: unused `recordError` in `server/functions/connectors-x.ts`; `no-control-regex` in `server/functions/dashboard.ts`; and unused imports, state, arrays, and obsolete dashboard components in `src/App.tsx`.
- Preview HTTP run #43269944103 succeeded, including exact-SHA READY deployment verification and authenticated multi-tenant HTTP tests.
- Vercel deployment `dpl_8JYb8wEAhVCCmLtjLqKcdDqDpqXy` was READY for the exact HEAD SHA.
- Therefore the backend was not yet fully validated: Preview HTTP passed, but CI did not reach the test/build stages.

## Scope and safety
- The corrections following this audit are restricted to `test/vercel-multitenant`.
- No Supabase migration, schema/data operation, production deployment, merge, or branch reconciliation is authorized by this record.
- Update this section with the new commit SHA and exact CI/Preview run IDs only after their results are available.


## Inteligência coletiva — etapa atual (02/12/2026)

- O Dashboard agora prepara uma seção de temas recorrentes baseada nos tópicos das análises individuais, com contagem de feedbacks distintos, dias ativos, distribuição de sentimento e até três trechos literais anonimizados por tema.
- Um padrão só é exibido quando aparece em pelo menos três feedbacks distintos no período e na organização selecionados. Registros duplicados não aumentam a recorrência, pois a agregação conta IDs distintos.
- Temas semelhantes ainda podem permanecer separados quando a análise individual usar rótulos diferentes; agrupamento semântico avançado fica em espera até existir volume real suficiente para calibrar falsos agrupamentos.
- Limitação observada nos dados de teste: 19 feedbacks fora do tenant legado, apenas 1 com tópicos preenchidos no momento da consulta. A interface deve apresentar ausência de recorrência, não inventar padrões.
- Ideia comercial: oferecer uma visão de “problemas que estão crescendo” combinando recorrência, aumento temporal e sentimento negativo, sempre mostrando o número de registros e evidências que sustentam o alerta.
- Frase de posicionamento: **“Não apenas ouça cada feedback. Descubra o que milhares deles estão tentando dizer juntos.”**


## Ideia em espera — arquitetura futura de três IAs para inteligência coletiva (02/12/2026)

### Visão estratégica
Avaliar futuramente uma arquitetura com três provedores de IA especializados, distribuindo tarefas conforme volume, complexidade, latência, qualidade exigida e custo. O objetivo é maximizar a inteligência útil entregue ao cliente com o menor custo operacional possível, sem fragmentar o contexto nem comprometer a consistência das análises.

Esta é uma proposta de arquitetura e roadmap, não uma decisão de integração imediata, contratação de planos pagos ou substituição do motor atual. A seleção final de modelos deve considerar disponibilidade, limites gratuitos, preços vigentes, privacidade, retenção de dados, termos de uso, estabilidade e qualidade medida em testes reais.

### Papéis propostos

1. **Gemini — processamento e distribuição de volume**
   - Receber grandes volumes de feedbacks e executar análises rápidas/rotineiras.
   - Preparar e distribuir resultados para módulos de volume e inteligência rápida.
   - Priorizar tarefas escaláveis e de menor complexidade, encaminhando casos que exijam maior profundidade para a camada central.
   - Produzir saídas estruturadas e rastreáveis, com evidências vinculadas aos feedbacks de origem.

2. **Groq — camada central e parceiro interativo**
   - Atuar como camada central de raciocínio refinado para feedbacks complexos e análises detalhadas.
   - Alimentar o Chat IA como parceiro interativo do cliente, interpretando resultados, contexto e evidências do produto.
   - Receber apoio de processamento e pré-organização de volume das demais IAs, sem delegar a elas a autoridade final sobre conclusões apresentadas ao cliente.
   - Manter consistência entre as respostas do Chat IA e os dados efetivamente persistidos pelo Motor IA. Groq é o provedor/plataforma pretendido nesta ideia; o modelo servido e sua adequação deverão ser avaliados separadamente.

3. **DeepSeek — contribuição de volume e geração textual**
   - Apoiar o Gemini no processamento de volume e em tarefas complementares.
   - Contribuir com elaboração/otimização de prompts e tratamento de entradas ou saídas longas, conforme limites e desempenho dos modelos disponíveis.
   - Apoiar a geração de respostas recomendadas e respostas automáticas no Inbox, sempre sujeitas a evidências, contexto do tenant, regras de segurança e revisão/autorizações configuradas pelo cliente.
   - Não enviar respostas automaticamente a usuários finais sem controles explícitos, rastreabilidade e salvaguardas contra conteúdo inventado ou inadequado.

### Princípios de roteamento e economia
- Encaminhar cada tarefa ao modelo de menor custo que atenda ao nível de qualidade, contexto e latência exigidos; escalar para modelos/camadas mais capazes quando a confiança ou a complexidade justificar.
- Usar saídas estruturadas, limites de tokens, sumarização e processamento em lotes quando isso reduzir custo sem perder evidências relevantes.
- Evitar chamadas redundantes entre provedores; definir claramente quem executa, quem revisa e quem responde em cada fluxo.
- Medir custo por feedback, por análise, por conversa e por resposta sugerida, além de latência, taxa de erro, consistência e qualidade humana.
- Manter fallback por indisponibilidade, limites de uso ou degradação de qualidade, sem bloquear o fluxo principal do SaaS.
- Não tratar a resposta de uma IA como evidência. Toda conclusão apresentada deve apontar para feedbacks e trechos reais, preservando isolamento multi-tenant e minimização de dados.
- Não compartilhar dados entre provedores sem avaliar privacidade, termos, retenção, região de processamento e necessidade de consentimento/configuração do cliente.
- Manter o Motor IA como fonte canônica das análises persistidas e contratos de domínio; provedores externos devem ser adaptadores substituíveis, não dependências espalhadas pelo produto.

### Etapas futuras de avaliação
1. Consolidar e validar Motor IA e Chat IA atuais antes de ampliar a arquitetura multi-IA.
2. Criar uma matriz de tarefas, volume, complexidade, qualidade mínima, latência e custo.
3. Fazer benchmark com amostras anonimizadas/seguras e casos reais representativos, comparando qualidade e custo dos provedores/modelos.
4. Validar se cada provedor oferece feedback suficiente e legítimo para produzir inteligência útil ao usuário, além de confirmar limites e condições de uso.
5. Implementar um roteador de modelos com telemetria, limites, fallback e avaliação contínua, começando por uma tarefa isolada e reversível.
6. Integrar gradualmente os fluxos de inteligência rápida, análise refinada, Chat IA e sugestões do Inbox; respostas automáticas devem começar em modo de rascunho/aprovação.
7. Revisar periodicamente a distribuição, pois modelos, preços, limites e desempenho mudam.

### Status
Ideia registrada para estudo futuro. Não implementar integrações Gemini, Groq ou DeepSeek nesta etapa. Prioridade atual: consolidar Motor IA, Chat IA e a integração entre ambos; depois avaliar a inteligência coletiva e a arquitetura multi-provedor com dados e benchmarks suficientes.
