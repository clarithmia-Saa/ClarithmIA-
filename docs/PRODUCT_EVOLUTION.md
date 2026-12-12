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

### P1 — Filtros de urgência e categoria
- Implementados filtros de urgência (baixa, média e alta, incluindo críticas na faixa alta) e categoria na API e na Inbox.
- A filtragem ocorre no servidor antes da paginação; categorias são descobertas a partir dos feedbacks retornados.
- Permanecem para etapas seguintes os filtros de intenção, status e equipe.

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

## 17. Inbox — cotas, retenção, filtros e resistência a picos (2026-12-09)

### P1 — Política aprovada de ciclo de vida e retenção

**Regras funcionais aprovadas**
- Feedback bruto (registro individual original, incluindo conteúdo identificável e metadados que permitam reconstruí-lo) deve ser excluído em até **30 dias**, conforme sua idade. A exclusão deve ocorrer em lotes seguros e não pode depender de ação manual do cliente.
- A inteligência derivada do feedback pode permanecer por até **90 dias**, respeitando o filtro/janela de inteligência já utilizado no produto. A expiração do feedback bruto não deve apagar prematuramente a inteligência ainda dentro dessa janela, desde que ela não retenha conteúdo bruto ou identificadores desnecessários.
- Feedback arquivado manualmente pelo usuário tem prazo máximo de **90 dias de idade total**, contado desde a criação/recebimento original, e não ganha retenção permanente. O arquivamento é um estado operacional solicitado pelo usuário, não uma extensão automática da retenção.
- A exclusão do feedback bruto e a expiração da inteligência são ciclos distintos. A interface e os processos de limpeza devem mostrar e executar cada prazo separadamente.
- Aplicar as regras respeitando solicitações de exclusão, obrigações legais e compromissos de privacidade. Não manter cópias ocultas do conteúdo excluído em logs, eventos, rascunhos ou anexos.
- Preservar auditoria mínima da operação (tenant, tipo de evento, data, quantidade e resultado), sem reproduzir o conteúdo removido.
- Exportação deve estar disponível antes da expiração quando suportada, com aviso claro de prazo; exportar não suspende nem reinicia a retenção.

**Separação dos dados**
- Dado bruto: manifestação individual recebida, com texto e contexto de origem; retenção máxima padrão de 30 dias.
- Inteligência individual: classificação, sentimento, intenção, temas, urgência, evidências e recomendações vinculáveis a um feedback; janela máxima de 90 dias.
- Agregados históricos: não presumir retenção indefinida. Só podem sobreviver além da janela individual se forem efetivamente anonimizados, não reidentificáveis, úteis em nível agregado e compatíveis com a política de privacidade. A política de produto atual não deve prometer isso como retenção ilimitada.

### P1 — Arquivamento manual e avisos de ciclo de vida

- A ação Arquivar deve ser explícita e manual. Não arquivar automaticamente para contornar limites de armazenamento.
- Exibir no detalhe, de forma discreta, a data de expiração do feedback e, quando aplicável, a data de expiração da inteligência.
- Ao arquivar, informar que o registro continuará sujeito ao limite máximo de 90 dias de idade total. Permitir desarquivar enquanto o registro ainda existir e estiver dentro da janela permitida.
- Próximo da expiração, oferecer exportação quando disponível e explicar o que será removido: feedback bruto, inteligência individual ou ambos.
- Após a expiração, não exibir conteúdo recuperável; eventual trilha de auditoria deve conter somente metadados mínimos.

### P1 — Resistência a picos e proteção da ingestão

- Separar ingestão/persistência de feedback do processamento de IA. Se IA estiver indisponível, limitada ou atrasada, o feedback legítimo deve ser persistido e marcado como aguardando análise, sem bloquear a entrada.
- Usar fila de processamento com concorrência limitada por Workspace, retries limitados com backoff, idempotência, deduplicação e proteção contra jobs duplicados.
- Implementar backpressure e limites por tenant/fonte para absorver picos sem permitir que um único Workspace degrade os demais.
- Aplicar paginação por cursor, consultas seletivas e índices alinhados aos filtros mais usados; evitar carregar grandes coleções no cliente.
- Priorizar persistência e integridade; processar análises em segundo plano e em lotes controlados. Não criar uma função serverless por integração ou por job. Preservar o limite operacional de **12 funções serverless** da aplicação e reutilizar infraestrutura existente sempre que possível.
- Não apagar feedback por causa de pico, fila cheia ou indisponibilidade de IA. Quando a capacidade for atingida, aplicar a modalidade de tolerância definida abaixo e informar claramente o estado.
- Monitorar taxa de entrada, tamanho/idade da fila, falhas, retries, latência e consumo por Workspace sem registrar conteúdo sensível nos logs.

### P1 — Modalidade comercial de tolerância de volume

- Registrar como alternativa comercial uma **margem de tolerância controlada** acima da cota nominal, em vez de bloquear imediatamente a ingestão ao atingir o limite.
- A tolerância deve ter teto, janela e política de excedente explícitos por plano/Workspace; não representa capacidade ilimitada nem autorização para perda silenciosa.
- Ao entrar na margem, alertar administradores e indicar consumo, excedente e consequência. Ao esgotar a margem, aplicar a política contratada: fila temporária com prazo definido ou bloqueio de novas entradas com resposta clara à fonte, sem descartar registros já persistidos.
- Deduplicar antes de contabilizar, diferenciar tentativas/repetições de feedbacks únicos aceitos e impedir que reenvios contem como novos registros.
- Definir cotas de recebimento, tolerância, armazenamento, processamento de IA e retenção como dimensões separadas. Não implementar limites apenas no frontend; enforcement deve ser server-side e seguro contra concorrência.

### P2 — Filtros visíveis, filtros discretos e filtros ocultos

**Princípio de interface**
- Manter poucos controles visíveis na barra principal, compacta e consistente com o seletor de período do Dashboard. Não expor dezenas de filtros simultaneamente.
- Os filtros devem existir somente quando houver suporte real no Workspace. Não inventar estados nem mostrar opções sem dados/funcionalidade.
- Filtros ocultos significam opções disponíveis em “Mais filtros” ou em menus contextuais, não critérios secretos que removam registros da visão “Todos”.

**Visíveis na barra principal**
- **Período**.
- **Triagem**: Todos, Prioritários, Sem encaminhamento e Atenção necessária (reunindo análise/sincronização com falha ou pendente, quando aplicável).
- **Ação**: Todos, Com ação/ticket e Sem ação, somente quando o ciclo de ações/tickets estiver persistido.
- Busca textual sempre acessível.
- Exibir filtros ativos como chips discretos, contagem de resultados e ação “Limpar”; manter acesso fácil à visão “Todos”.

**Discretos em “Mais filtros”, sem aviso persistente**
- Sentimento, categoria/tópico, canal/fonte, responsável/equipe e prioridade/urgência.
- Não lidos/novos, reabertos, aguardando resposta e sem responsável.
- Com rascunho de resposta pendente, com anexo/evidência, relacionados e possíveis duplicados — apenas quando essas dimensões estiverem efetivamente implementadas.
- Estados detalhados de ticket/ação, como solicitado, criado, ativo, concluído ou atrasado, sem confundir recomendação de IA com ação executada.

**Filtros de sistema/diagnóstico, ocultos por padrão**
- Aguardando análise, análise concluída, análise falhou/precisa de retry, sincronização pendente/falhou e processamento em andamento.
- Próximos da expiração, arquivados manualmente, exportados, expirados aguardando limpeza e falha na exclusão.
- Esses filtros devem aparecer em “Mais filtros” ou em uma área de diagnóstico/gestão, não na barra principal. Um estado crítico pode gerar um aviso contextual, mas não deve criar ruído visual contínuo.
- Registros com falha ou próximos da expiração nunca podem ficar inacessíveis; visão “Todos” deve continuar abrangendo todos os registros ainda retidos.

**Avisos associados aos filtros**
- Avisar quando houver falha que exija intervenção, sincronização interrompida, análise presa além do limite operacional ou exclusão/expiração que não tenha sido concluída.
- Não notificar apenas porque um filtro foi aplicado, porque existe feedback positivo ou porque um registro mudou para um estado rotineiro.
- Mostrar estados informativos no próprio Inbox sempre que isso resolver a necessidade sem gerar notificação externa.

### P2 — Política de notificações sem spam

- **Notificação imediata/in-app** para eventos que exigem ação: falha persistente de sincronização, falha de processamento que não se recuperou após retries, risco de perda/recusa de ingestão, erro na rotina de exclusão e incidente que afete múltiplos registros.
- **Avisos agrupados** para expiração: consolidar por Workspace e janela (por exemplo, um resumo diário dos feedbacks que expiram em breve), em vez de enviar uma notificação por registro.
- **Alertas de cota** em poucos marcos configuráveis (ex.: aproximação do limite, entrada na margem de tolerância e esgotamento), com deduplicação e período de silêncio para não repetir o mesmo alerta continuamente.
- **Resumo periódico** para eventos informativos e não urgentes: volume recebido, itens próximos da expiração e pendências recuperáveis. Preferir digest diário/semanal configurável.
- **Sem notificação individual** para cada feedback recebido, cada análise concluída, cada arquivamento manual, cada exclusão rotineira ou cada alteração de filtro. Essas informações ficam no Inbox e no painel de consumo/ciclo de vida.
- Agrupar alertas iguais por Workspace, deduplicar por evento/causa, aplicar cooldown, respeitar preferências e fuso horário, e permitir configurar destinatários por papel.
- Alertas críticos de integridade/segurança não devem ser silenciados por preferências comuns; definir canal e escalonamento com parcimônia.
- Cada aviso deve explicar o que ocorreu, impacto, quantidade afetada, ação recomendada e link para a área correspondente, sem expor conteúdo sensível em notificações externas.

### P2 — Painel de consumo e ciclo de vida
- Exibir volume recebido no ciclo, cota, tolerância disponível, armazenamento, tamanho/idade da fila, feedbacks próximos da expiração e inteligência dentro da janela de 90 dias.
- Separar visualmente: recebimento, margem de tolerância, armazenamento, retenção de feedback bruto e retenção de inteligência.
- Mostrar datas e quantidades agregadas, com acesso aos registros afetados apenas para usuários autorizados.
- Permitir exportação em lote quando suportada, sem suspender a expiração.

### Oportunidades comerciais futuras — Enterprise

- Registrar como alternativa exclusiva do plano **Enterprise** a retenção de inteligência por até **1 ano**, com política, custos, privacidade, anonimização e controles próprios. Não confundir inteligência anual com conservação de feedback bruto.
- Registrar como alternativa exclusiva do plano **Enterprise** a retenção de feedback bruto por até **6 meses**, sujeita a limites de armazenamento, obrigações legais, solicitações de exclusão e política de privacidade.
- Essas modalidades são oportunidades de diferenciação comercial para avaliação futura; não alteram a regra padrão aprovada (feedback bruto até 30 dias; inteligência até 90 dias) e não estão autorizadas para implementação nesta etapa.
- A extensão Enterprise deve ser contratada e comunicada explicitamente, com limites e datas de expiração visíveis. Não inferir que arquivamento manual concede a extensão.

### Critério de qualidade para comentários de anúncios e engajamento artificial

- O Inbox deve coletar comentários de anúncios somente quando forem manifestações substantivas e legítimas sobre produto, serviço, experiência, suporte, entrega, preço, qualidade ou intenção real do usuário, e quando a API/plataforma fornecer acesso autorizado e contexto suficiente.
- **Não tratar como feedback útil** comentários de engajamento artificial, como mensagens que apenas repetem uma palavra/frase para receber link, participar de sorteio, desbloquear conteúdo ou cumprir uma mecânica promocional, sem opinião ou manifestação relevante.
- Excluir esses comentários do conjunto de inteligência por regra de qualidade/classificação, sem confundi-los com reclamações, dúvidas ou intenção de compra. Quando a classificação for incerta, encaminhar para revisão ou categoria de baixo valor, em vez de contaminar métricas e insights.
- Não prometer coleta universal de comentários de anúncios: cobertura depende das permissões, endpoints, tipo de conta/anúncio e limitações da plataforma. A integração deve declarar exatamente quais comentários consegue obter.
- Antes de ativar coleta de comentários de anúncios, aplicar o critério permanente de integração: **“Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”** Se a fonte gerar predominantemente engajamento mecânico ou não fornecer contexto legítimo, não priorizar a coleta.
- A política deve ser transparente e auditável, respeitando termos da plataforma e privacidade; não descartar manifestações substantivas apenas por serem comentários em anúncios.

### Critérios de conclusão
- Testes comprovam separação dos prazos de feedback bruto (30 dias), inteligência individual (90 dias) e arquivamento manual (máximo 90 dias de idade total).
- Limpeza é idempotente, em lotes, isolada por tenant e auditável sem preservar conteúdo excluído.
- Testes de pico validam ingestão, deduplicação, backpressure, filas, limites por Workspace e recuperação sem perda silenciosa.
- Filtros visíveis permanecem compactos; filtros avançados e diagnósticos ficam discretos, e “Todos” continua acessível.
- Notificações são agrupadas, deduplicadas, configuráveis e acionáveis; operações rotineiras não geram spam.
- Comentários promocionais de engajamento artificial não contaminam a inteligência; comentários substantivos só são coletados quando houver acesso legítimo e suporte da plataforma.

**Estado:** regras de produto e diretrizes acima aprovadas para registro no roadmap; nenhuma implementação de código, banco, cron ou notificação é autorizada por esta atualização documental. P1 para retenção, integridade e resistência a picos; P2 para filtros, notificações e painel. Extensões Enterprise permanecem oportunidades comerciais futuras.


### Atualização de implementação — retenção Inbox (10/12/2026)

- Migration versionada: `supabase/migrations/20261210010000_inbox_retention_30_90_days.sql`.
- Aplicada no banco de teste `gzxvyfhaxeyurdkqdvwm` e no banco principal `tawvmtfqvcniaoqovpzq`.
- Função `public.apply_inbox_retention()` executa redação do conteúdo bruto a partir de 30 dias e expiração da inteligência individual aos 90 dias, sempre calculados a partir de `feedback.received_at`.
- O job `clarithmia-inbox-retention` foi agendado diariamente às 03:30 UTC via `pg_cron` nos dois bancos.
- Preservação: mantém o registro base de feedback para evitar cascata em tickets, comentários e atividades; mantém estado, atribuição, prioridade e histórico humano dos tickets; limpa detalhes de atividade derivados, rascunhos de IA não enviados e payloads de sugestões vencidas. Jobs pendentes de feedback já expirado são interrompidos.
- A função não foi executada manualmente durante a implantação; a primeira execução ocorrerá pelo cron. Portanto, a quantidade de registros efetivamente redigidos ainda não foi validada.
- Processamento automático de IA continua pendente: a fila existe, mas o acionamento autenticado do worker no Preview ainda não foi validado. Não ativar cron de processamento enquanto o bypass da proteção Vercel e o segredo do worker não estiverem comprovadamente sincronizados.


## 2026-12-10 — Inbox: acionamento automático de IA (diagnóstico e correções)

- Diagnóstico confirmado no banco de teste: fila inbox_ai_jobs tinha 19 itens pendentes, todos sem tentativa (attempt_count = 0); o único cron ativo do Inbox era o de retenção, sem acionador do worker.
- A rota centralizada POST /api/inbox/process está publicada e responde 405 corretamente a GET. Isso confirma roteamento, não autenticação nem processamento real.
- O banco de teste possui pg_cron e pg_net; o banco principal ainda não possui pg_net. Nenhum cron do worker foi ativado nesta intervenção.
- Correção de código: em server/functions/inbox-process.ts, o agendamento de retry agora usa um prazo curto independente (5 s) quando a execução principal já esgotou seu deadline. Evita deixar job preso até o lease expirar só porque a gravação do retry herdou um deadline vencido.
- Correção de configuração: api/index.ts permanece como função serverless centralizada; vercel.json define maxDuration: 60 para permitir que o worker use o deadline interno de 30 s com margem para persistência/retry, sem criar nova função serverless.
- Pendente / bloqueio operacional: as credenciais de worker e bypass Preview não foram validadas ponta a ponta e a tentativa de sincronização Vault/Vercel não foi concluída com confirmação segura. Não habilitar cron até que os dois segredos sejam sincronizados e uma chamada POST autenticada retorne sucesso.
- Pendente: processar um job de teste, confirmar análise + rascunho draft + job concluído; testar retry e idempotência; só então ativar cron no banco de teste e posteriormente preparar configuração de produção separada.
- Estado: correção parcial em implementação; automação ainda não validada. Não declarar o Bloco A concluído.

- Verificação posterior (2026-12-10): deployment da branch no commit f354aab8 está READY e a URL alias oficial da branch responde 405 em GET, confirmando que a rota está publicada e que o Vercel MCP consegue acessá-la via share-link temporário. Isso não valida POST nem a autenticação do worker.
- A consulta ao Vault confirma somente os segredos inbox_worker_secret e inbox_worker_url; não há segredo de bypass registrado. O último teste pg_net recebeu HTTP 401 Protected deployment. A criação/rotação e sincronização de segredos foi bloqueada pelo controle de segurança da ferramenta; nenhum valor foi gravado nem deve ser presumido correto.
- Situação atual: acionamento automático continua bloqueado pela proteção SSO do Preview até provisionar, de forma coordenada, o bypass Vercel e o bearer do worker nos dois lados. Não criar cron ativo antes de testar POST autenticado.

## 2026-12-10 — Inbox: acionamento recorrente validado

Esta atualização substitui os estados pendentes de acionamento automático registrados acima.

- O cron `clarithmia-inbox-ai-worker` já está **ativo** no banco de teste `gzxvyfhaxeyurdkqdvwm`, com frequência de **1 minuto** (`* * * * *`).
- O acionador usa `pg_cron` + `pg_net` e lê URL, bearer do worker e bypass exclusivamente do Supabase Vault. A URL aponta para o alias Preview da branch `test/vercel-multitenant`.
- Os três segredos necessários estão presentes no Vault; seus valores não são registrados nesta documentação.
- Validação operacional: as 12 respostas HTTP mais recentes do worker foram 200, sem timeout ou erro de transporte. As cinco execuções mais recentes do cron foram `succeeded`.
- A resposta mais recente do worker confirmou `claimed: 0`, `completed: 0`, `failed: 0`, esperado porque a fila já estava vazia.
- Fila no momento da verificação: 19 jobs `completed`, nenhum pendente/falho/em processamento. Há 19 sugestões de IA com status `pending`, preservadas para revisão humana; isso não representa jobs de processamento pendentes.
- O worker reivindica no máximo **1 job por chamada** (`p_limit: 1`); a RPC usa `FOR UPDATE SKIP LOCKED`, lease de 4 minutos e limite de 5 tentativas. O endpoint continua centralizado em `api/index.ts`; nenhuma função serverless adicional foi criada.
- A RPC de reivindicação não concede execução a `anon` ou `authenticated`; somente `service_role` pode executá-la.
- O cron de retenção `clarithmia-inbox-retention` segue ativo diariamente às 03:30 UTC.

**Limitação operacional informada:** a cadência atual consome até um job por minuto por chamada. Isso prioriza previsibilidade e baixa concorrência; filas maiores podem levar mais tempo para esvaziar. Ajustar o lote exige reavaliar duração de IA, limites de execução e backpressure antes de elevar concorrência.

**Escopo:** somente banco de teste e Preview da branch. O banco principal não foi alterado nem recebeu cron de IA; a produção permanece deliberadamente desativada até provisionar e validar separadamente `pg_net`, Vault e credenciais Production.

**Estado:** acionamento automático no ambiente de teste validado e ativo. Retenção recorrente também está agendada; a execução efetiva da rotina de retenção ainda precisa de validação de resultado. O Bloco A completo permanece aberto até validar retenção real, retry/idempotência sob falha e teste de carga/backpressure.


## 2026-12-10 — Inbox: Etapa 1, busca e consulta global

- [x] Busca saiu do filtro exclusivamente local dos 50 registros carregados e passou a consultar o endpoint existente `GET /api/feedback` com o parâmetro `q`.
- [x] A API aplica busca textual no banco, limitada à organização autenticada, cobrindo conteúdo, autor, handle, assunto, origem, canal, categoria e resumo da análise.
- [x] Paginação preserva o termo pesquisado ao carregar mais resultados; a troca de consulta invalida respostas antigas para evitar que resultados atrasados sobrescrevam a pesquisa atual.
- [x] Campo de busca usa debounce para reduzir requisições durante digitação.
- [x] Implementação reutiliza a função/API existente; nenhuma nova função serverless ou alteração de banco foi necessária.
- [ ] CI, typecheck, testes API e Preview HTTP devem concluir no commit final desta etapa.
- [ ] Validar manualmente no Preview pesquisas por conteúdo, autor e resumo, incluindo correspondência em páginas posteriores, filtros combinados e troca rápida de termos.
- [ ] Confirmar que o usuário de uma organização não encontra feedbacks de outra organização.

**Limitação informada:** a busca global cobre os campos textuais consultados pelo endpoint, mas os filtros de sentimento, canal e arquivamento ainda operam sobre os resultados carregados no cliente. A cobertura server-side desses filtros pertence às próximas etapas da Fase 1.

**Estado:** implementação de código registrada na branch de teste; validação automatizada e manual pendentes. Sem alterações nos bancos Supabase ou em Production.


### Atualização de implementação — Fase 1, Etapa 2: filtros globais (11/12/2026)

- A API existente `GET /api/feedback` agora recebe e aplica `source`, `sentiment` e `since` no PostgREST antes de limitar/paginar os resultados.
- O filtro temporal usa `received_at`, que representa o recebimento do feedback, em vez de `created_at` (que pode refletir outra etapa do ciclo de processamento).
- Valores inválidos de fonte/sentimento agora retornam erro 400 explícito em vez de serem silenciosamente ignorados.
- A interface envia busca, período, sentimento e integração juntos na mesma consulta; alterações reiniciam a paginação e descartam respostas antigas.
- A lista de integrações conhecidas é acumulada a partir das páginas recebidas para manter opções já descobertas durante a navegação.
- Isolamento continua baseado em `identity.orgId` resolvido pela autenticação; o cliente não pode escolher livremente o tenant. Nenhuma função serverless ou migration foi adicionada.
- O filtro de arquivados permanece local nesta etapa: seu estado reside em `inbox_feedback_state` e será tratado separadamente para evitar uma consulta/junção inadequada nesta API.
- Adicionado teste de API para combinação de tenant + busca + fonte + sentimento + período + paginação, e validação de parâmetros inválidos.
- Validação de Preview ainda não concluída nesta etapa. A execução anterior de HTTP falhou somente no teste independente de Chat IA por timeout 504 do provedor Gemini; 20 dos 21 testes passaram, incluindo autenticação e isolamento dos tenants. Esse incidente não foi tratado como falha dos filtros nem corrigido dentro deste escopo.

**Estado:** implementação enviada à branch de teste; CI e Preview da nova revisão pendentes. Nenhum banco Supabase ou ambiente Production foi alterado.
