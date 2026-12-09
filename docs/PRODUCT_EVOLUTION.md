# ClarithmIA — Product Evolution

> Backlog vivo de funcionalidades, melhorias de experiência, interface e decisões de produto.
>
> **Escopo atual de registro:** branch `test/vercel-multitenant`. Este documento não autoriza implementação automática, alterações no banco, deploy, merge ou mudanças na `main`. Ideias são futuras por padrão; melhorias pequenas só entram na etapa corrente quando forem seguras e diretamente relacionadas ao escopo aprovado.

## Procedimento permanente

1. Durante cada auditoria, correção ou conversa de produto, identificar oportunidades em todas as abas e fluxos relevantes.
2. Registrar a ideia aqui no Git e resumi-la no chat do projeto.
3. Classificar por módulo, impacto, dependências e prioridade.
4. Revisar o backlog quando uma etapa for concluída ou quando surgir evidência nova.
5. Não transformar uma ideia em escopo de implementação sem avaliar impacto técnico, dados, segurança, custos e dependências.
6. Preservar a identidade visual vigente do ClarithmIA; melhorias incrementais têm preferência sobre reformulações sem necessidade comprovada.

## Critérios de prioridade

- **P0 — Essencial:** segurança, integridade dos dados, isolamento multitenant ou bloqueio funcional.
- **P1 — Alta:** confiabilidade de métricas, fluxos centrais e experiência que impede o uso correto do produto.
- **P2 — Média:** ganho importante de produtividade, análise, clareza ou experiência.
- **P3 — Exploratória:** diferenciação, conveniência ou expansão futura.

---

## 1. Reports

### P1 — Fonte única e confiável de métricas
- Conectar a interface à API e RPC existentes, removendo valores demonstrativos.
- Manter loading, erro e empty states explícitos.
- Não apresentar NPS nem taxa de resolução como métricas disponíveis enquanto faltarem escala de avaliação e ciclo de vida de resolução verificáveis.
- Filtros e gráficos devem derivar da mesma resposta validada e respeitar o tenant selecionado.

### P2 — Exportação XLSX (nova ideia registrada)
- Adicionar **Excel (.xlsx)** como formato de exportação, ao lado de CSV e PDF.
- A planilha deve conter dados tabulares filtrados, período, filtros aplicados, data/hora de geração e definições das métricas.
- Considerar múltiplas abas: resumo executivo, série temporal, distribuição por sentimento/canal e dados detalhados, apenas quando esses dados estiverem disponíveis e autorizados.
- Preservar tipos numéricos e datas reais; não exportar indicadores indisponíveis como zero ou estimativas.
- Avaliar biblioteca, tamanho do bundle, geração no servidor versus cliente e proteção contra fórmulas maliciosas em campos textuais.
- **Prioridade:** P2. **Dependências:** contrato final da API, filtros reais e estratégia de exportação. Não adicionar dependência antes de avaliar bundle e manutenção.

### P2 — Comparação de períodos equivalentes
- Comparar 7/30/90 dias com o período anterior equivalente.
- Exibir variação absoluta e percentual somente quando ambos os períodos tiverem dados suficientes.
- Não sugerir causalidade a partir de simples variação.

### P2 — Filtros interativos nos gráficos
- Permitir selecionar canal, sentimento ou categoria diretamente nos gráficos e sincronizar o estado com os filtros da página.
- Oferecer indicação visual clara dos filtros ativos e ação para limpar seleção.

### P2 — Relatórios programados
- Agendamento de relatórios por e-mail, com frequência, fuso horário, destinatários e permissões por organização.
- Exigir preferências explícitas, auditoria de envios e controles de descadastro/entrega.

### P3 — Modelos de relatório
- Modelos executivo, produto, suporte e engenharia, usando apenas métricas comprovadas e descrições consistentes.

---

## 2. Dashboard

### Direção visual aprovada
- Preservar a identidade atual e modernizar incrementalmente, sem redesenhar toda a aplicação.
- Para os componentes em evolução, priorizar gradiente de branco frio com cinza metálico; remover o preto do gradiente.
- Em **Sentiment distribution** e **Feed volumes**, preferir branco frio sólido quando o gradiente reduzir a legibilidade.
- Manter hierarquia, espaçamento e cards consistentes com os blocos já modernizados.

### P1 — Contexto multitenant explícito
- O Dashboard consulta membership com `maybeSingle()` e envia o `organization_id` para a API. O fluxo global também ainda sinaliza que múltiplas organizações não têm seleção configurada.
- Evoluir para contexto de organização selecionada, sem escolher silenciosamente o primeiro vínculo.
- Troca de organização deve atualizar consultas e limpar dados anteriores antes de mostrar novos indicadores.
- **Dependência:** decisão/implementação transversal do seletor de organização/workspace.

### P2 — Comparação e contexto dos KPIs
- Permitir comparar períodos equivalentes e explicar a janela temporal usada.
- Adicionar tooltips com definição, fonte e regra de cálculo de cada indicador.
- Distinguir claramente zero real, ausência de dados e métrica indisponível.

### P2 — Exploração a partir dos gráficos
- Clique em sentimento, canal, urgência ou dia deve levar à Inbox com filtros correspondentes, preservando período e organização.
- Exibir filtros ativos na navegação de retorno.

### P2 — Saúde das integrações acionável
- Tornar cada estado de integração navegável para detalhes de última sincronização, quantidade persistida e erro seguro/explicável.
- Ações de tentar novamente devem respeitar idempotência, permissões e limites do conector.

### P2 — Fuso horário
- Oferecer fuso de visualização configurável por workspace, mantendo armazenamento consistente e deixando explícito quando a agregação estiver em UTC.

---

## 3. Inbox

### P1 — Feedback real e persistência de ações
- A implementação observada usa `t.inbox.feedbacks` como coleção da interface; validar e concluir a conexão com feedback persistido na API.
- Persistir status, resolução, atribuição, ticket e escalonamento no backend, com autorização por organização e histórico de auditoria.
- Não tratar ações locais ou exemplos de interface como alterações reais.

### P2 — Busca e filtros combinados
- Busca textual por conteúdo/autor e filtros por período, canal, sentimento, urgência, categoria e status.
- Permitir combinar filtros, salvar visualizações e compartilhar apenas dentro das permissões da organização.

### P2 — Operação em lote
- Seleção múltipla para atribuir, categorizar, priorizar ou resolver feedbacks.
- Exigir confirmação para ações destrutivas ou de grande alcance e registrar auditoria.

### P2 — Contexto e navegação
- Manter filtros ao abrir/fechar detalhes e navegar entre feedbacks.
- Melhorar estados vazios, carregamento, paginação e acessibilidade por teclado.

---

## 4. Sources / Integrations

### P1 — Observabilidade de sincronização
- Exibir última tentativa, última sincronização bem-sucedida, registros recebidos/persistidos, duração e erro acionável sem expor segredos.
- Diferenciar claramente conectado, pendente, sincronizando, erro e desconectado.

### P2 — Saúde e diagnóstico por conector
- Histórico de sincronizações, diagnóstico de permissões/escopos, expiração de credenciais e instruções de reconexão.
- Ações de reconectar, pausar e sincronizar novamente com confirmação e feedback real.

### P2 — Catálogo de fontes
- Mostrar requisitos, dados coletados, frequência/limites e capacidades de cada integração antes da conexão.
- Distinguir conectores disponíveis no plano atual dos que exigem upgrade, sem bloquear a leitura de dados já existentes.

---

## 5. AI Chat

### P1 — Respostas fundamentadas nos dados reais
- A interface observada contém respostas e intenções predefinidas para prompts conhecidos. Evoluir para respostas apoiadas por consultas autorizadas e contexto real da organização.
- Incluir referências internas aos filtros/período usados, indicar ausência de dados e evitar inventar métricas.
- Respeitar isolamento multitenant, permissões, limites de uso e auditoria.

### P2 — Ações verificáveis
- Quando o chat sugerir navegar, exportar ou executar uma ação, mostrar o escopo e exigir confirmação quando houver mutação.
- Informar resultado real da ação; não simular conclusão.

### P2 — Histórico e continuidade
- Histórico pesquisável por usuário/organização, com controles de retenção e exclusão.
- Permitir continuar uma análise preservando período, filtros e fontes autorizadas.

### P2 — Modos Analytical / Build
- Definir claramente capacidades, limites, permissões e consumo de cada modo.
- Relacionar recursos avançados aos planos sem comprometer a segurança ou a qualidade das respostas.

---

## 6. Workspace / Team

### P1 — Persistência real e permissões
- Validar que configurações, convites, papéis e membros são persistidos no backend; a implementação observada contém defaults e membros de demonstração e um salvamento temporizado local.
- Aplicar RBAC no servidor, convites com expiração, aceite seguro, revogação e trilha de auditoria.
- Não exibir sucesso de salvamento antes da confirmação do servidor.

### P1 — Seletor de organização/workspace
- Fluxo para usuários vinculados a múltiplas organizações, com troca explícita e contexto visível.
- Garantir que todas as abas e APIs usem o mesmo contexto selecionado.
- **Prioridade transversal:** P1; dependência central para completar a experiência multitenant.

### P2 — Gestão de equipe
- Convites pendentes, reenviar/cancelar, alteração de papel, remoção e última atividade.
- Restringir ações por papel e evitar que o último administrador seja removido ou rebaixado.

### P2 — Preferências do workspace
- Persistir idioma, fuso, alertas, digest e automações com feedback de salvamento real.
- Separar preferências pessoais das configurações compartilhadas da organização.

---

## 7. Billing / Plans

### P1 — Estado de assinatura vindo do provedor
- A tela observada contém valores/defaults locais de plano, uso e renovação, e alterações de plano/cancelamento simuladas no componente.
- Integrar com provedor de cobrança e backend antes de apresentar plano, consumo, renovação, cancelamento ou upgrade como estado real.
- Webhooks idempotentes, reconciliação de eventos, histórico de faturas e tratamento de falhas.

### P1 — Entitlements por plano
- Centralizar capacidades, limites, assentos, conectores, exportações e uso de IA em regras server-side.
- Bloquear abuso no backend, não apenas esconder botões no frontend.
- Comunicar limites e opções de upgrade sem interromper ações já autorizadas.

### P2 — Transparência de consumo
- Mostrar período de cobrança, consumo atual, limite, previsão e histórico de uso com definições consistentes.
- Alertas configuráveis antes de atingir limites.

---

## 8. Fluxos transversais e design system

### P1 — Organização selecionada como contexto global
- Um único contexto de organização deve alimentar Dashboard, Inbox, Reports, Sources, AI Chat, Workspace e Billing.
- Trocas de tenant devem cancelar requisições pendentes, limpar caches/dados anteriores e revalidar permissões.

### P2 — Design system consistente
- Consolidar tokens de cores, superfícies, gradientes, bordas, sombras, tipografia, espaçamento e estados.
- Priorizar contraste e legibilidade; evitar gradientes decorativos em gráficos ou dados densos.
- Documentar componentes e padrões reutilizáveis para cards, filtros, tabelas, empty/loading/error states e modais.

### P2 — Acessibilidade e responsividade
- Revisar navegação por teclado, foco, labels, contraste, leitores de tela e layouts em telas pequenas em todas as abas.

---

## 9. Instagram / Interações sociais

### P1 — Responder comentários e feedbacks pelo ClarithmIA (escopo aprovado para a integração inicial)
- Além de coletar, contextualizar e analisar comentários do Instagram, permitir que usuários autorizados respondam a comentários diretamente pela interface do ClarithmIA.
- A resposta deve estar vinculada ao comentário e à publicação de origem, com confirmação clara do envio e tratamento de erros/limites da API.
- Aplicar autorização por organização, controle de papel, trilha de auditoria e proteção contra respostas duplicadas.
- A permissão `instagram_manage_comments` deve ser mantida na configuração Meta para suportar leitura/gerenciamento e a capacidade de resposta, sujeita à validação dos endpoints e requisitos atuais da Meta.
- **Limite explícito do escopo atual:** não construir ferramenta de publicação de posts, agendamento de conteúdo, gerenciamento de anúncios ou caixa de entrada de mensagens privadas. Não solicitar permissões exclusivamente destinadas a essas capacidades nesta fase, salvo se a Meta demonstrar dependência técnica obrigatória.
- **Prioridade:** P1 para avaliar e planejar após a conexão OAuth e sincronização de comentários estarem estáveis. Não amplia automaticamente o escopo da etapa OAuth atual.

### P3 — Evolução futura: central de gestão de redes sociais
- Ideia comercial/produto futura, registrada mas **não aprovada para implementação no momento**: evoluir o ClarithmIA Connect para uma central de gestão de redes sociais.
- Possíveis capacidades futuras: criação e publicação de conteúdo, calendário/agendamento editorial, gestão de mensagens privadas e fluxos ampliados de interação em múltiplas redes.
- Essa expansão deverá ser avaliada separadamente quanto a demanda dos clientes, valor comercial, permissões e revisão de aplicativos das plataformas, limites das APIs, segurança, custos e impacto na experiência.
- **Diretriz atual do produto:** manter o ClarithmIA focado em análise e gestão de feedbacks, com resposta a comentários como extensão operacional pontual; a central social completa permanece no roadmap futuro.

---

## Registro de decisões e revisões

| Data | Decisão / registro | Estado |
|---|---|---|
| 2026-11-14 | Criar este backlog como registro oficial de ideias e decisões de produto/design para todas as abas. | Aprovado pelo usuário |
| 2026-11-14 | Adicionar XLSX como formato de exportação do Reports, além de CSV e PDF. | Ideia futura P2 |
| 2026-11-14 | Preservar identidade visual atual; branco frio + cinza metálico, sem preto no gradiente dos componentes em evolução. | Direção visual aprovada |
| 2026-11-14 | Registrar seletor de organização/workspace como dependência transversal para multitenancy de múltiplas organizações. | P1 — futuro |
| 2026-11-18 | Para a integração Instagram inicial, manter o ClarithmIA focado em coleta/análise de feedbacks e adicionar resposta a comentários pela interface; não implementar publicação, agendamento, anúncios ou mensagens privadas nesta fase. | Escopo aprovado pelo usuário |
| 2026-11-18 | Registrar como visão futura a evolução do ClarithmIA Connect para uma central de gestão de redes sociais, sem autorização de implementação agora. | P3 — futuro |

## Como manter este documento

- Acrescentar entradas com data, módulo, problema/oportunidade, benefício, prioridade, dependências e critério de conclusão.
- Ao iniciar uma etapa, indicar quais ideias serão incorporadas e quais permanecerão futuras.
- Ao concluir, atualizar o estado para: proposta, priorizada, planejada, em implementação, validada, entregue ou descartada (com justificativa).
- Resumir no chat do projeto cada inclusão ou mudança de prioridade.


## 2026-11-21 — ClarithmIA Connect / Integrations

A aba Sources passa a ser apresentada como **Integrations**, mantendo o ID interno `sources` para compatibilidade. A direção visual aprovada inclui um CTA-pílula central **Connect your integration**, com exemplos visuais de YouTube, Zendesk e App Store, mais uma explicação curta do propósito.

A experiência está organizada em quatro áreas: Connected, Discover, Activity e Settings. Connected e Discover reutilizam os fluxos existentes; Activity exibe por enquanto o último status/horário de sincronização fornecido pela API (não é histórico completo); Settings é informativa nesta etapa.

**Ideia comercial/frase:** “Cada conexão revela uma perspectiva. Todas juntas revelam o que realmente importa.”

**Informativo de produto:** catálogo Discover não equivale a coleta operacional disponível; autorização concluída não garante feedback coletado. A interface deve diferenciar conexão, permissões, sincronização e feedback efetivamente persistido.


---

## 10. Inbox — Inteligência conectada à execução

### Direção de produto
O Inbox deve evoluir de uma caixa de entrada para um centro de execução: compreender feedbacks, conectar manifestações relacionadas, recomendar ações e acompanhar o resultado. A IA deve reduzir trabalho operacional sem retirar o controle da equipe.

### P1 — Tickets internos vinculados a feedbacks
- Criar tickets próprios da ClarithmIA para reclamações, problemas, dúvidas que exijam investigação e feedbacks negativos que demandem acompanhamento.
- Um ticket deve conter título, descrição, categoria, prioridade, status, equipe/responsável, origem, timestamps, comentários privados e histórico.
- Manter o ciclo de vida do ticket independente do status do feedback: resolver/arquivar o feedback não encerra automaticamente o trabalho interno.
- Evitar tickets duplicados para o mesmo problema/feedback e permitir relacionar vários feedbacks a um problema/ticket quando a modelagem estiver pronta.
- Elogios e feedbacks positivos simples não devem gerar tickets por padrão; permitir exceções configuráveis.
- Integrações externas de tickets (Jira, Linear etc.) ficam como adaptadores futuros, sem tornar a ClarithmIA dependente delas.

### P1 — IA como coordenadora de processos do Inbox
- Conectar análise de sentimento, intenção, urgência, tema, contexto histórico e identificação de feedbacks semelhantes.
- Recomendar ações coerentes: criar ticket, sugerir prioridade, atribuir equipe, escalar, adicionar ao roadmap, preparar resposta ou apenas registrar.
- Apresentar justificativa e evidências da recomendação; permitir aceitar, editar ou rejeitar antes de qualquer mutação.
- Registrar sugestões, decisões humanas, execução e resultado para auditoria e melhoria de qualidade.
- A autonomia deve ser configurável por Workspace: somente analisar; recomendar; executar ações internas aprovadas por regras; responder automaticamente apenas quando houver autorização explícita e suporte técnico seguro.
- Nunca enviar respostas externas enquanto a configuração global do Workspace, a configuração da integração e a capacidade do provedor não permitirem.
- Não simular IA: recomendações só devem ser apresentadas como geradas por IA quando houver motor real e contexto de dados autorizado.

### P2 — Agrupamento de feedbacks e problemas recorrentes
- Identificar feedbacks semanticamente semelhantes e agrupá-los por causa provável, produto/área, canal e período.
- Permitir que um ticket represente um problema recorrente com múltiplos feedbacks relacionados.
- Mostrar volume afetado, evolução, sentimento, urgência e fontes, sem contar duplicatas como manifestações independentes.
- Permitir revisão humana de agrupamentos e desmembramento quando a similaridade não representar a mesma causa.

### P2 — Métricas de operação e resolução
- Medir tempo até primeira ação, tempo até atribuição, tempo de resolução do ticket e reaberturas.
- Exibir gargalos por equipe, categoria, prioridade, origem e período.
- Distinguir feedback marcado como resolvido de ticket efetivamente concluído.
- Só calcular métricas com timestamps e estados persistidos e auditáveis.

### P2 — Colaboração e contexto no detalhe do feedback
- Comentários internos privados, histórico cronológico unificado, rascunhos de resposta e contexto do ticket no mesmo fluxo.
- Navegar entre feedbacks relacionados e tickets sem perder filtros e contexto do Inbox.
- Deixar explícito o que é interno e o que será enviado externamente.

### P3 — Aprendizado operacional com revisão humana
- Usar decisões confirmadas (classificação corrigida, equipe escolhida, ticket aceito/rejeitado e resolução) como sinais de avaliação de qualidade.
- Disponibilizar métricas de precisão/aceitação das sugestões por tipo e Workspace.
- Não usar dados de uma organização para treinar ou expor informações a outra organização.

---

## 11. Onboarding e ativação de integrações

### P2 — Chat IA como guia de primeira configuração
- Após cadastro, direcionar novos usuários para uma experiência guiada no Chat IA, explicando como conectar a primeira fonte e o que será possível analisar.
- Após autenticação de usuários recorrentes, abrir o Dashboard como página padrão.
- O guia deve distinguir conexão autorizada, sincronização concluída e feedback efetivamente coletado; não prometer insights antes de haver dados suficientes.

### P1 — Critério de legitimidade e utilidade de cada integração
- Antes de adicionar uma integração, responder obrigatoriamente: **“Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”**
- Documentar quais objetos/dados são coletados, sua origem, contexto, permissões, cobertura, limites e frequência.
- Avaliar volume potencial, representatividade, qualidade, duplicidade e legitimidade de uso antes de priorizar o conector.
- Não promover uma fonte como integração de feedback se ela só fornece métricas de vaidade ou dados sem contexto suficiente para produzir inteligência acionável.

---

## 12. Posicionamento e mensagens comerciais

### Proposta central
A ClarithmIA transforma feedback disperso em inteligência compreensível e ações acompanháveis. O diferencial não é apenas coletar opiniões: é conectar fontes, entender padrões, orientar equipes e acompanhar a resolução.

### Frases registradas
- “Não basta ouvir seus usuários. É preciso transformar o que eles dizem em decisões e ações.”
- “Sua equipe não precisa responder a tudo manualmente. A ClarithmIA entende o contexto e ajuda a transformar cada interação em uma oportunidade.”
- “Cada conexão revela uma perspectiva. Todas juntas revelam o que realmente importa.”
- “Do feedback à decisão. Da decisão à ação.”
- “Uma reclamação pode ser isolada. Um padrão recorrente pode revelar o próximo grande problema a resolver.”

### Oportunidades comerciais / diferenciação
- Inbox como centro de relacionamento inteligente, conectando feedback, análise, ticket, colaboração e resposta.
- Inteligência coletiva: um problema recorrente pode consolidar centenas de manifestações em uma visão operacional.
- Autonomia de IA configurável: o cliente escolhe quanto delega, preservando aprovação humana para ações sensíveis.
- Indicadores de resolução e gargalos como extensão de gestão de experiência, não apenas análise de sentimento.
- Avaliar futuramente pacotes de colaboração, automações, retenção histórica e analytics avançado conforme custos e uso real; não fixar preços ou limites sem evidências.

---

## Registros de decisões e revisões — adições

| Data | Decisão / registro | Estado |
|---|---|---|
| 2026-11-25 | Inbox deve funcionar como centro de execução conectado à IA; tickets internos são destinados principalmente a reclamações, problemas e dúvidas que exigem acompanhamento. | Direção de produto registrada |
| 2026-11-25 | Tickets internos devem ter ciclo de vida independente do feedback; integrações externas de tickets ficam para etapa futura. | Diretriz recomendada; validar detalhes antes de implementação externa |
| 2026-11-25 | IA deve conectar análise, recomendações, tickets, atribuição, roadmap e rascunhos; autonomia configurável e envio externo condicionado a permissões e suporte real. | Roadmap P1/P2; execução automática não autorizada |
| 2026-11-25 | Agrupamento de feedbacks semelhantes e métricas de tempo de resolução registrados como diferenciais de produto. | P2 — futuro |
| 2026-11-25 | Registrar o critério de legitimidade/utilidade antes de priorizar qualquer nova integração. | Procedimento permanente |
| 2026-11-25 | Registrar Chat IA como onboarding pós-cadastro e Dashboard como destino padrão de usuários recorrentes. | Direção de experiência registrada |


---

## 13. AI Summary — contrato de inteligência estruturada

### Direção aprovada — 2026-11-26
O AI Summary deve responder progressivamente a cinco perguntas: **o que aconteceu, qual a intenção, por que pode ter acontecido, qual impacto potencial e o que a equipe pode fazer agora**.

### Contrato versionado preparado
- Preservar os campos legados de síntese, sentimento, urgência, tópicos, justificativas e confiança.
- Reservar payload estruturado opcional e versionado (`analysis_schema_version`, `analysis_details`) para intenção, intensidade emocional, hipótese de causa, fatores contribuintes, evidências, impacto potencial, recomendações, padrões relacionados e notas de confiança.
- Campos opcionais permanecem ausentes/nulos até que um motor real tenha evidência para preenchê-los. Não inferir impacto financeiro, churn, retenção ou recorrência sem dados.
- Separar fatos observados, hipóteses e recomendações; causa provável nunca deve ser apresentada como causa confirmada.
- Recomendações devem carregar justificativa/evidência e, quando houver ação compatível, apontar para ações existentes do Inbox (ticket, escalonamento, roadmap ou rascunho de resposta).
- Padrões relacionados exigem mecanismo real de similaridade e IDs de feedback autorizados no mesmo Workspace; não contar duplicatas como manifestações independentes.
- Confiança deve ser contextualizada por tarefa e acompanhada de limitações; a confiança do classificador heurístico atual não equivale à confiança de um LLM.

### Limite técnico explícito
O pipeline atual `clarithmia-sim-1` é um classificador heurístico determinístico, não um modelo generativo. Ele fornece sinais preliminares (sentimento, categoria, tópicos, urgência, razões e resumo simples). Intenção detalhada, impacto, causa contextual, recomendações inteligentes e agrupamento semântico permanecem dependentes do futuro motor de IA. A interface deve identificar a análise heurística e não preencher essas lacunas com conteúdo demonstrativo.

### Sequência de evolução
1. Contrato e persistência compatíveis com dados legados.
2. Motor real com saída estruturada, validação de schema, evidências e tratamento de baixa confiança.
3. Recomendações conectadas ao fluxo de aprovação/execução do Inbox, com auditoria e permissões por Workspace.
4. Similaridade entre feedbacks e análise agregada por fonte/período, com isolamento multitenant.

**Estado:** contrato e apresentação inicial em implementação; motor real e recomendações geradas por IA ainda não implementados.


---

## 14. Roteamento de provedores de IA — Gemini/Groq (2026-12-09)

### Direção aprovada
- Meta de distribuição: Gemini como provedor primário em 80% e Groq em 20% das tarefas estritamente seguras e sem contexto do Workspace.
- Groq permanece como provedor de todas as tarefas que analisam feedbacks reais, registros do Workspace, dados de Inbox/Tickets, relatórios com evidências do tenant ou texto fornecido pelo usuário para análise.
- O roteamento de dados reais para Groq exige habilitação explícita e confirmação de Zero Data Retention.
- Gemini gratuito não recebe feedback bruto, texto de cliente, identificadores, registros individuais nem contexto de Workspace. Não usar o Gemini como fallback para requisições que contenham dados reais.
- Em tarefas genéricas elegíveis, o provedor secundário configurado funciona como fallback quando o primário falha ou está limitado; o percentual 80/20 descreve a seleção primária, não o total final após fallback.
- Não adicionar serviços pagos, novas funções serverless ou migrações de banco para esta alteração.

### Limitações e monitoramento
- A proporção real depende de ambos os provedores estarem configurados e disponíveis; sem credencial Gemini, não há participação Gemini.
- A distribuição 80/20 é probabilística e sem estado, não uma garantia estatística em janelas pequenas.
- Medir futuramente apenas provedor, categoria geral da tarefa, resultado e latência; nunca registrar prompts, feedbacks, conteúdo pessoal ou payloads de clientes.
- Reavaliar a política somente mediante mudança documentada nos termos/controles de privacidade do provedor ou autorização específica para serviço pago com proteção contratual adequada.

### Ideia comercial
- Posicionar a arquitetura como “IA híbrida com roteamento consciente de privacidade”: eficiência em tarefas gerais sem comprometer o isolamento e a confidencialidade dos dados dos clientes.

**Estado:** política implementada na branch de teste; aguardando CI e validação do Preview.


---

## 15. Padrão de entregas executivas — Reports e Chat IA (2026-12-09)

### Direção aprovada
- PDF, Excel e PowerPoint seguem padrão executivo visual, consistente e orientado a evidências, tanto no Reports quanto no Chat IA.
- Distribuição de sentimento prioriza gráfico de rosca, com total central, legenda, quantidades e percentuais.
- No PDF, a rosca de sentimento ocupa uma página A4 exclusiva, com gráfico grande e legenda lateral.
- No Excel, gráficos nativos e editáveis acompanham as tabelas de origem: rosca para sentimento e barras para comparações/rankings de categorias, canais, origens, tópicos e urgência.
- No PowerPoint, sentimento recebe rosca ampla; barras permanecem para comparações. Narrativa e dados de suporte são preservados.
- O padrão é automático para Reports e Chat IA. Só muda quando o usuário solicitar explicitamente outro formato ou estilo.
- Não inventar gráficos quando faltarem valores verificáveis, denominador coerente ou dimensão quantitativa adequada. CSV permanece tabular.

### Integridade e limitações
- Percentuais usam o denominador e o snapshot efetivamente exportados.
- Não preencher datas sem dados como zeros fictícios nem misturar registros individuais com snapshots agregados.
- A rosca é omitida quando não há classificações positivas válidas; os demais conteúdos permanecem disponíveis.
- PowerPoint usa elementos vetoriais editáveis; Excel usa gráficos nativos; PDF usa desenho vetorial.

**Estado:** padrão aprovado e aplicado parcialmente nesta branch de teste; validação pendente.


---

## 16. Inbox — filtros inteligentes, priorização e experiência compacta (2026-12-09)

### P1 — Triagem operacional automática (filtros internos/padrão)
- Criar estados operacionais derivados de dados persistidos, sem depender de filtros manuais: **IA analisado**, **aguardando análise**, **análise falhou/precisa de nova tentativa**, **sincronização pendente**, **sincronização falhou** e **processamento em andamento**.
- Diferenciar falha de análise por IA de falha de sincronização da fonte; são problemas distintos e devem encaminhar para ações de correção diferentes.
- Identificar feedbacks que já originaram uma solicitação/ação operacional (ex.: ticket criado/solicitado, escalonamento, atribuição ou outra ação suportada) e os que ainda não receberam encaminhamento.
- Priorizar a triagem de feedbacks ainda sem encaminhamento, para reduzir manifestações esquecidas. Essa prioridade nunca deve se sobrepor a sinais críticos/urgentes, SLAs ou regras explícitas de prioridade.
- Sugestão de ordem padrão: (1) críticos/urgentes e itens com SLA vencendo; (2) feedbacks sem ação/encaminhamento; (3) falhas de análise ou sincronização que bloqueiem a inteligência; (4) itens já encaminhados aguardando acompanhamento; (5) itens concluídos/arquivados. A ordenação deve ser configurável e explicável.
- Não ocultar silenciosamente registros por meio desses padrões: filtros automáticos devem funcionar como visões/segmentos padrão, com indicação discreta do escopo ativo, contagens e acesso fácil a “Todos”. Falhas nunca podem desaparecer da fila.
- Estados devem vir de eventos/campos reais e auditáveis. Não inferir que um ticket foi criado apenas porque a IA o recomendou; distinguir recomendação, solicitação aceita, criação confirmada e ticket ativo.

### P2 — Filtros adicionais escolhidos pelo usuário
- Manter os filtros que já existem e permitir combinações com: status do feedback, estado da análise IA, estado da sincronização, existência/estado de ticket ou ação, prioridade/urgência, sentimento, categoria/tópico, canal/fonte, responsável/equipe e período.
- Considerar filtros úteis adicionais: não lidos/novos, sem responsável, aguardando resposta, reabertos, feedbacks relacionados/possíveis duplicados e com rascunho de resposta pendente.
- Exibir apenas opções aplicáveis aos dados e recursos efetivamente disponíveis no Workspace; não apresentar filtros de integrações ou ações ainda não implementadas como se fossem funcionais.
- Preservar filtros e ordenação ao abrir/fechar detalhes, navegar entre feedbacks e retornar do Dashboard/Reports. Oferecer limpeza individual e “limpar tudo”.

### P2 — Barra compacta de filtros no padrão do Dashboard
- Substituir a apresentação extensa/espalhada dos filtros por seletores compactos no estilo do seletor de **período** do Dashboard, adaptados ao Inbox.
- Agrupar por dimensões claras (ex.: Período, Triagem, Ação/Ticket, Prioridade, Fonte e Mais filtros), usando popovers/menus compactos quando houver muitas opções.
- Manter busca textual acessível e mostrar filtros ativos como resumo/chips discretos, com contagem de resultados e ação para limpar.
- Em telas menores, permitir quebra/rolagem horizontal sem esconder o estado ativo nem prejudicar teclado, leitores de tela ou toque.
- A seleção deve atualizar a consulta/listagem real, não apenas o estado visual. Evitar consultas redundantes e preservar paginação/ordenação de forma consistente.

### Critérios de conclusão
- Cada estado automático tem definição, origem de dados e transições documentadas.
- Testes cobrem combinações de filtros, tenant isolation, paginação, persistência de estado e casos de falha/retry.
- Nenhum feedback fica inacessível por estar em estado de falha, com ticket ou sem encaminhamento.
- A ordenação prioriza criticidade e trabalho sem encaminhamento sem confundir recomendação de IA com ação efetivamente executada.

**Estado:** proposta registrada; não implementada nesta atualização. Prioridade P1 para triagem confiável e P2 para filtros configuráveis/compactação visual.

## 17. Inbox — cotas de feedbacks e política de retenção por plano (2026-12-09)

### P1 — Cotas de recebimento e armazenamento
- Definir limites por Workspace/plano para feedbacks recebidos e, separadamente, para armazenamento de dados/anexos quando aplicável.
- Definir a unidade de contagem: feedback único aceito e persistido após deduplicação, distinguindo tentativas de ingestão, eventos repetidos e registros efetivamente armazenados.
- Especificar ciclo de renovação, fuso horário, tratamento de importações/backfills e como mudanças de plano afetam cotas.
- Alertar antes do limite e explicar o comportamento ao atingi-lo; nunca descartar feedback silenciosamente. Avaliar retenção temporária/fila de espera ou política de excedente antes de bloquear ingestão.
- Aplicar enforcement no servidor, por tenant, com operações idempotentes e proteção contra concorrência.

### P1 — Retenção e exclusão automatizada
- Definir prazo de retenção de feedback bruto por plano/Workspace e executar exclusão em lotes pequenos, seguros, idempotentes e isolados por tenant.
- Mapear dependências antes da exclusão: análises individuais, rascunhos, anexos, relações, tickets e eventos. Preservar registros operacionais apenas quando houver justificativa e política explícita.
- Exibir prazo/expiração prevista e permitir exportação antes da exclusão, respeitando obrigações legais, solicitações de exclusão e políticas de privacidade.
- Registrar auditoria da política executada, quantidade removida, falhas e novas tentativas sem reter o conteúdo excluído.
- Separar retenção de feedback bruto de métricas históricas agregadas. Agregados só podem permanecer quando forem suficientemente anonimizados, não reidentificáveis e compatíveis com a política de privacidade.

### P2 — Transparência de consumo
- Painel de uso com volume no ciclo, limite, percentual consumido, armazenamento, feedbacks próximos da expiração e histórico de consumo.
- Notificações configuráveis antes de atingir a cota e antes de expirar dados.
- Diferenciar claramente cota de recebimento, limite de armazenamento e período de retenção; não apresentar tudo como um único “limite de feedbacks”.

### Oportunidade comercial
- Retenção histórica ampliada pode ser um diferencial de planos superiores, desde que a política seja transparente e não prejudique direitos de privacidade ou exclusão.

**Estado:** proposta registrada; sem alterações em código ou banco. Prioridade P1 para definir regras e proteção contra perda de dados; P2 para painel e alertas.
