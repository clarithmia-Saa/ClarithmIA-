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
