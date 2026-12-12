# Atualização profunda do Inbox e da IA — escopo e roadmap

**Registrado:** 11/12/2026  
**Status:** escopo aprovado para implementação; ainda não implementado por este registro.  
**Branch-alvo:** `test/vercel-multitenant`  
**Ambiente de banco para desenvolvimento:** Supabase TEST (`gzxvyfhaxeyurdkqdvwm`).  
**Produção/banco principal:** fora do escopo de execução automática; qualquer sincronização exige etapa própria, validação e autorização.  
**Objetivo:** tornar o Inbox confiável, responsivo e economicamente sustentável, preservando feedbacks e usando IA somente quando houver valor real e elegibilidade comercial.

## 1. Princípios obrigatórios

1. O feedback original nunca pode ser descartado pela triagem de IA. Baixo sinal significa não analisar, não apagar.
2. Análise e resposta recomendada são capacidades separadas. A falha/inelegibilidade da resposta não pode apagar nem impedir a análise.
3. Urgência operacional não é sentimento: um texto neutro pode ser crítico e uma crítica pode ter baixa urgência.
4. Plano e elegibilidade são validados no backend, antes de qualquer geração de resposta. Ocultar apenas na interface não é proteção suficiente.
5. Nenhuma resposta é enviada automaticamente. O rascunho continua sujeito à revisão humana.
6. Isolamento estrito por organização/tenant em jobs, cache, métricas, limites e reaproveitamento.
7. Preferir regras determinísticas, cache exato e infraestrutura existente antes de adicionar modelos, APIs ou serviços pagos.
8. Não ultrapassar o teto de 12 funções serverless Vercel. Estender a API/worker existente; não criar função adicional sem necessidade comprovada.
9. Não executar testes com custo real de provedor sem validar credenciais, limites, orçamento e escopo do teste.
10. Nenhuma alteração no banco principal/Production como consequência automática da implementação no TEST.

## 2. Elegibilidade comercial de respostas recomendadas

### Matriz aprovada

| Plano comercial | Urgência elegível para sugestão | Comportamento |
|---|---|---|
| Free | Baixa e média | Pode gerar rascunho econômico dentro dos limites do plano |
| Pro | Baixa, média e alta | Pode gerar rascunho com capacidade compatível |
| Business | Baixa, média, alta e crítica | Pode usar rota de IA especializada para casos críticos |

- Se plano e urgência forem incompatíveis, a sugestão simplesmente não aparece e nenhuma chamada de geração é feita.
- A análise necessária para classificar urgência continua disponível a todos os planos; a restrição é sobre gerar a resposta, não sobre esconder um risco operacional.
- A decisão de elegibilidade deve ser centralizada e aplicada no backend antes de chamar o modelo. A interface também deve refletir o estado, sem revelar controles indevidos.
- Não gerar rascunho quando a análise indicar que não há necessidade útil de responder, salvo regra contextual explícita.
- Verificar a existência de rascunho válido antes de chamar o modelo.
- A matriz é regra de produto aprovada, mas a nomenclatura técnica atual do repositório usa `free`, `pro` e `ultra`. A correspondência entre `ultra` e o novo `business` permanece pendente de decisão comercial. Não renomear plano, alterar preços ou billing sem essa decisão.
- Não introduzir recursos pagos de fornecedores externos como dependência obrigatória. A IA especializada Business deve começar como arquitetura de roteamento configurável; fornecedor/modelo e custos precisam ser avaliados antes da ativação.

### Fluxo de decisão da resposta

1. Carregar análise persistida e versão compatível.
2. Determinar urgência, confiança e intenção/necessidade de resposta.
3. Resolver plano efetivo da organização no backend.
4. Aplicar a matriz plano × urgência.
5. Se incompatível: registrar estado de inelegibilidade e encerrar sem gerar ou mostrar sugestão.
6. Se elegível: verificar rascunho válido existente.
7. Se não houver: verificar cache/reuso permitido.
8. Gerar apenas quando necessário, dentro do orçamento/limite do plano.
9. Persistir rascunho, modelo/rota, versão e metadados de custo/uso disponíveis.

## 3. Economia de IA: triagem, cache e prevenção de chamadas redundantes

### 3.1 Triagem local sem LLM

Detectar deterministicamente:
- somente emojis;
- somente pontuação/símbolos;
- ruído sem palavras reconhecíveis;
- risadas genéricas isoladas (`kkkkkkkk`, `hahahahaha`, `lololol` e equivalentes);
- comentários artificiais de anúncio/palavra mágica quando identificáveis na ingestão.

Regras conservadoras:
- Nunca classificar como ruído quando houver conteúdo significativo misturado: “kkkk esse produto é horrível”, “😂 adorei o atendimento”, “???? por que meu pagamento falhou?”, “não gostei”, “ruim”, “bug”, “não funciona” devem seguir para análise.
- Rating/avaliação estruturada com valor significativo impede descarte mesmo se o texto for vazio ou composto por emojis.
- Considerar subject, texto, idioma, rating e demais sinais legítimos disponíveis.
- Em casos ambíguos, processar normalmente.
- Preservar o feedback e registrar estado/motivo, por exemplo `ignored_low_signal`; não apagar a linha.
- Feedbacks filtrados não entram indevidamente em sentimento, qualidade, métricas ou relatórios de conteúdo analisado.
- Não usar LLM para decidir se o conteúdo é ruído.

### 3.2 Cache/reuso de análises

- Primeira versão baseada em correspondência exata após normalização determinística; sem embeddings nem APIs pagas.
- Chave com hash robusto de texto normalizado, subject, idioma, rating e contexto pertinente, versão do prompt/schema e modelo.
- Escopo inicial estritamente por organização. Nunca reutilizar entre tenants.
- Reaproveitar somente análises válidas e compatíveis com modelo, prompt e schema atuais.
- Invalidar/recalcular quando versão de prompt/schema/modelo mudar.
- Copiar resultado para o feedback individual, preservando seu ID, histórico e rastreabilidade da origem/reuse key.
- Cada feedback permanece um registro independente.
- Definir TTL/expiração e política de limpeza do cache.
- Não reutilizar rascunho de resposta entre feedbacks diferentes: respostas dependem do contexto individual.
- Não reutilizar análises antigas sem compatibilidade comprovada.

### 3.3 Ordem correta das operações

- Consultar se já existe rascunho válido antes de executar `generateInboxReply`.
- Não gerar rascunho para feedback inelegível por plano/urgência.
- Não gerar resposta para feedback que não demande retorno útil.
- Separar falha de análise da falha de geração do rascunho; a análise deve permanecer disponível se a resposta falhar.

### 3.4 Medição de economia

Registrar, por organização e período:
- itens ignorados por triagem local;
- cache hits/misses;
- análises efetivamente solicitadas;
- respostas não geradas por inelegibilidade;
- rascunhos existentes reaproveitados;
- tentativas, retries e falhas;
- tokens reportados pelo provedor, quando disponíveis;
- estimativas identificadas explicitamente como estimativas quando o provedor não informar uso real.

Não declarar economia percentual sem medição real comparável.

## 4. Robustez do worker e proteção de capacidade

- Implementar controle de concorrência/lease específico para Gemini, pois o limiter atual protege Groq, enquanto Gemini é o provedor de produção observado.
- Definir limites por organização e globais, evitando que um tenant monopolize o provedor.
- Tratar HTTP 429, timeouts e indisponibilidade como falhas transitórias com backoff exponencial, jitter quando adequado e respeito a Retry-After.
- Não abandonar silenciosamente jobs ao atingir tentativas; prever recuperação controlada, observabilidade e reprocessamento seguro de falhas terminais.
- Separar etapas de análise e resposta, com estados independentes e idempotência.
- Processar pequenos lotes de forma controlada somente após medir duração, concorrência, memória, timeout e custo. Começar conservadoramente; não aumentar throughput por suposição.
- O worker atual processa um job por execução; avaliar ganho de lote limitado sem exceder a capacidade da infraestrutura e o teto de 12 funções.
- Preservar a rota centralizada e o worker já existentes; não multiplicar funções Vercel.
- Falha de rascunho não deve invalidar análise concluída.
- Tornar retries idempotentes para evitar análises e respostas duplicadas.

## 5. IA especializada e segurança de respostas

- Business poderá receber resposta recomendada para urgência crítica através de uma rota especializada.
- A especialização deve ser configurável e isolada da lógica de planos; nenhum fornecedor ou modelo pago será presumido como disponível.
- Antes de ativar fornecedor/modelo, comparar qualidade, custo total, latência, disponibilidade, limites, privacidade, retenção, DPA, subprocessadores, regiões e compatibilidade LGPD/GDPR.
- Manter modelo econômico para tarefas simples e não encaminhar todo feedback para o modelo mais caro.
- Casos críticos, jurídicos, privacidade, segurança, crise ou baixa confiança continuam exigindo revisão humana; “Business” não autoriza envio automático.
- Nunca inventar correções, reembolsos, prazos, compensações, escalonamentos ou promessas.
- Guardar modelo/rota, versão, justificativa de elegibilidade e trilha de auditoria do rascunho.

## 6. Experiência e interface do Inbox

- Exibir claramente estados distintos: aguardando análise, analisado, falha/retry, baixo sinal/ignorado, resposta não elegível pelo plano, resposta não necessária e rascunho disponível.
- Quando a sugestão não aparece por incompatibilidade de plano/urgência, comunicar de forma discreta e objetiva, sem sugerir que a análise falhou.
- Não exibir botão/área vazia de resposta como se fosse erro quando a sugestão não é elegível.
- Preservar contexto, evidências e explicação da urgência.
- Manter filtros e dropdowns responsivos em desktop/mobile; textos devem quebrar linha e menus não podem ser cortados ou sobrepostos.
- Manter as tags de “Detalhes do feedback” dentro do espaço reservado, respeitando o informativo de exclusão/retenção.
- Preservar IDs técnicos discretos e a hierarquia de ações rápidas.
- Estados de IA e elegibilidade precisam ser acessíveis e traduzidos corretamente nos idiomas suportados.

## 7. Persistência e dados

Antes de criar migration:
- mapear schema atual de `feedback`, `inbox_ai_jobs`, `inbox_feedback_state`, `inbox_ai_suggestions` e `inbox_replies`;
- verificar estados existentes, constraints, RLS, índices, triggers e cascatas;
- escolher se os novos estados/metadados pertencem ao feedback, job ou tabela própria, evitando duplicação;
- garantir organização/tenant em todas as chaves e políticas;
- prever migração reversível/compatível e backfill controlado;
- não sobrescrever análises históricas sem versão compatível;
- preservar feedback original, tickets, comentários, arquivos e histórico;
- aplicar migrations primeiro no banco TEST; sincronização do principal é etapa posterior e explícita.

## 8. Testes obrigatórios

### Triagem
- emoji puro, pontuação pura, ruído aleatório e risada isolada são ignorados sem chamada de IA;
- ruído misturado com reclamação/pergunta/elogio legítimo segue para análise;
- rating significativo impede filtragem;
- texto curto legítimo, múltiplos idiomas e caracteres Unicode são preservados;
- feedback original continua armazenado e não contamina indicadores de análise.

### Cache
- hit e miss;
- isolamento por organização;
- diferença de idioma, rating, subject ou contexto gera chave distinta quando relevante;
- mudança de prompt/schema/modelo invalida cache;
- cópia mantém rastreabilidade e identidade de cada feedback;
- TTL e limpeza funcionam.

### Resposta e planos
- Free: baixa/média elegíveis; alta/crítica bloqueadas sem chamada;
- Pro: baixa/média/alta elegíveis; crítica bloqueada sem chamada;
- Business: todas elegíveis, com rota especializada para crítica;
- plano desconhecido, ausente ou inválido falha fechado;
- rascunho existente não chama modelo;
- elogio sem necessidade de retorno não gera resposta;
- a UI não exibe sugestão incompatível, mas a análise/urgência permanece visível;
- tentativa de contornar a regra no cliente não funciona.

### Robustez
- Gemini 429, timeout, indisponibilidade e Retry-After;
- retries e leases sem jobs perdidos ou duplicados;
- falha de resposta preserva análise;
- concorrência e lote limitados;
- isolamento por tenant e limites por organização;
- nenhuma nova função serverless desnecessária.

### Regressão e experiência
- filtros, dropdowns, modal e tags no desktop/mobile;
- idiomas e quebra de texto;
- Inbox, arquivados, tickets, comentários e ações rápidas;
- limites de retenção e arquivamento sem regressões;
- testes de API, tipos, lint, build e testes existentes.

## 9. Roadmap de execução

### Fase 0 — Reconhecimento e contrato de dados
- [ ] Confirmar HEAD da branch e estado real dos arquivos antes de editar.
- [ ] Mapear fluxo de ingestão → feedback → job → análise → resposta → UI.
- [ ] Mapear schema, estados, billing e permissões atuais.
- [ ] Definir contrato de estados e idempotência sem alterar comportamento.
- [ ] Confirmar mapeamento comercial `ultra` versus `business` antes de qualquer mudança de billing.
**Saída:** mapa técnico, plano de migrations e testes; nenhum dado alterado.

### Fase 1 — Integridade e confiabilidade do pipeline
- [ ] Separar formalmente análise e geração de resposta.
- [ ] Garantir que falha da resposta não afete análise.
- [ ] Corrigir ordem de consulta de rascunho existente antes de gerar.
- [ ] Implementar retry/backoff/lease e recuperação de jobs.
- [ ] Adicionar proteção de concorrência para Gemini e limites por organização.
- [ ] Garantir idempotência.
**Saída:** pipeline previsível e resistente a 429/timeouts, ainda sem otimizações avançadas.

### Fase 2 — Triagem determinística e estados
- [ ] Implementar regras locais conservadoras de baixo sinal.
- [ ] Preservar feedback e rating; registrar motivo/estado.
- [ ] Excluir itens ignorados das métricas de análise.
- [ ] Expor estados de processamento no Inbox.
**Saída:** ruído deixa de consumir IA sem perda de registros legítimos.

### Fase 3 — Cache e economia de chamadas
- [ ] Implementar hash/versionamento e cache por organização.
- [ ] Aplicar TTL, invalidation e rastreabilidade.
- [ ] Reutilizar análises compatíveis.
- [ ] Medir hits, misses, chamadas e tokens/custos disponíveis.
**Saída:** duplicatas não geram análises redundantes e economia passa a ser mensurável.

### Fase 4 — Planos, urgência e resposta recomendada
- [ ] Implementar matriz Free/Pro/Business no backend.
- [ ] Bloquear geração incompatível antes da chamada ao modelo.
- [ ] Preservar a classificação de urgência em todos os planos.
- [ ] Gerar somente quando houver necessidade de resposta.
- [ ] Não mostrar sugestão incompatível na interface.
- [ ] Validar falha fechada para plano desconhecido.
**Saída:** custo da geração respeita a oferta comercial e a interface comunica corretamente.

### Fase 5 — IA especializada Business
- [ ] Definir critérios objetivos de encaminhamento para IA especializada.
- [ ] Avaliar modelos/fornecedores e custo/qualidade/privacidade.
- [ ] Implementar roteamento configurável e fallback seguro (sem downgrade silencioso em caso crítico).
- [ ] Testar respostas críticas com avaliação humana.
**Saída:** capacidade especializada disponível somente após decisão técnica/comercial e validação de fornecedor.

### Fase 6 — Refinamento completo do Inbox
- [ ] Integrar estados de IA e elegibilidade à experiência dos detalhes.
- [ ] Refinar filtros, menus, tags, mensagens informativas e responsividade.
- [ ] Validar traduções, acessibilidade e estados vazios/erro/carregamento.
- [ ] Regressão de tickets, comentários, arquivamento e retenção.
**Saída:** experiência coerente, sem confundir “não elegível” com “falha de IA”.

### Fase 7 — Validação controlada e rollout
- [ ] Executar testes automatizados completos e análise de limites de funções.
- [ ] Fazer teste real temporário somente após confirmar credenciais Gemini, limites, orçamento e ambiente.
- [ ] Validar fluxo ponta a ponta com feedback sintético/temporário autorizado.
- [ ] Remover apenas os dados de teste criados para a validação, sem atingir registros legítimos.
- [ ] Observar fila, retries, custo, latência, cache e erros.
- [ ] Atualizar documentação com resultados reais e pendências.
- [ ] Planejar sincronização do banco principal em etapa separada, com autorização.
**Saída:** rollout seguro, mensurável e reversível.

## 10. Critérios globais de conclusão

- Nenhum feedback legítimo é perdido pela triagem ou por falha de IA.
- Nenhuma sugestão incompatível com plano/urgência é gerada ou exibida.
- A urgência continua visível mesmo quando a resposta é bloqueada pelo plano.
- Análises e respostas têm estados, retries e falhas independentes.
- Cache não cruza organizações e respeita versões.
- Chamadas redundantes são evitadas e economia é medida.
- O worker permanece dentro da capacidade e do limite de 12 funções serverless.
- Nenhuma resposta é enviada sem aprovação humana.
- Testes automatizados e validação controlada passam; limitações não verificadas permanecem documentadas.

## 11. Decisões ainda pendentes

1. Confirmar se o atual plano técnico `ultra` será renomeado/substituído por Business ou se Business será um quarto plano.
2. Definir qual modelo/fornecedor, se algum, será a IA especializada Business. Não há aprovação de gasto/contratação neste documento.
3. Definir orçamento/limites de geração por plano após medir custos reais.
4. Definir a política comercial de eventual excedente e o que acontece quando a cota mensal termina.

## 12. Registro de aprovação

O usuário aprovou o escopo de robustez do worker, proteção de capacidade Gemini, retries, processamento controlado, separação análise/resposta, triagem local, cache por tenant, prevenção de chamadas redundantes e matriz de elegibilidade de respostas Free/Pro/Business em 11/12/2026.

Este documento registra o escopo e a ordem proposta. **Não representa implementação, migration aplicada, teste executado ou deploy concluído.**


## Checkpoint de robustez concorrente — 11/12/2026

- Implementada sincronização transacional entre rascunho AI editado e sugestão pendente; bloqueio consultivo compartilhado por tenant/feedback.
- Índice único parcial garante no máximo uma sugestão de resposta pendente por feedback/organização. Worker recupera conflito relendo e atualizando a sugestão vencedora.
- TEST: prova com dados sintéticos confirmou sincronização de conteúdo/modelo, isolamento entre duas organizações e rejeição de inserção concorrente duplicada. Todos os dados de prova foram removidos.
- CI run `48871344682`: success; 344 testes API aprovados, 0 falhas; lint, typechecks, build, testes auxiliares, RLS e benchmark Knowledge concluídos.
- Preview run `48871344734`: pendente no momento deste checkpoint; deployment READY e testes HTTP multi-tenant ainda não confirmados.
- Não há alteração no banco principal, novas funções serverless ou auto-send.


## Checkpoint de Fase 6 — estados de resposta no Inbox (11/12/2026)

- A IA especializada Business (Fase 5) permanece deliberadamente em espera até contratação/decisão de modelo definitivo. Nenhum fornecedor, modelo ou gasto foi ativado.
- O detalhe do feedback agora diferencia os estados `pending`, `processing`, `not_required`, `not_eligible`, `retryable_failed`, `terminal_failed` e `draft_available` sem confundir inelegibilidade ou falha de rascunho com falha da análise.
- Se um rascunho estiver marcado como disponível mas não puder ser carregado, a interface apresenta aviso explícito em vez de ocultar o estado.
- A resposta manual passou a ser descrita como texto escrito/editado pela equipe; o hint anterior dizia incorretamente que todo rascunho manual era criado pela IA.
- O estado visual antes chamado “Respondido” foi corrigido para “Rascunho salvo”, porque o fluxo atual apenas persiste rascunho e não envia mensagem. Toast igualmente esclarece que nenhuma mensagem foi enviada.
- Mensagens adicionadas em Português e Inglês; avisos usam regiões acessíveis `role=status`/`role=alert` e CSS responsivo com quebra de texto.
- Nenhuma migration ou escrita de banco foi necessária nesta subetapa; TEST e Production não sofreram alterações.
- Aguardando GitHub Actions após o commit para confirmar lint, typechecks, testes e build.


## Checkpoint adicional de Fase 6 — restauração de rascunhos manuais (11/12/2026)

- Corrigida a restauração do estado visual de resposta manual após recarregar o Inbox.
- Antes, o salvamento criava corretamente uma linha em `inbox_replies` e marcava o item na sessão atual, mas a inicialização restaurava apenas `inbox_feedback_state`, tabela que não armazena o indicador de rascunho manual. Assim, a tag/ação “Resposta salva” podia desaparecer após reload.
- A inicialização agora consulta, no mesmo workspace, somente respostas `manual` em estado `draft` e recompõe `actions.replied` por feedback. Não consulta nem altera rascunhos de IA, não mistura organizações e não envia mensagens.
- Alteração somente no frontend; nenhuma migration, escrita ou sincronização de banco foi necessária.
- Validação GitHub Actions deste checkpoint ainda pendente.


## Checkpoint de calibração de urgência em lotes diretos — 12/12/2026

- A execução HTTP `48914517553` revelou que o lote de texto direto foi corretamente processado com `evidenceScope=none`, mas o Gemini classificou como Alta um bloqueio de toda a equipe com prazo contratual no mesmo dia; a regra aprovada exige Crítica.
- O problema não era consulta ao workspace: o endpoint corretamente não carregou feedbacks para esse pedido. A resposta do modelo também acrescentou saudação e texto genérico sobre ausência de registros, apesar do lote ser independente do workspace.
- Adicionada normalização determinística pós-modelo para o caso estrito de bloqueio amplo + prazo contratual no mesmo dia, corrigindo a urgência para Crítica somente quando ambos os sinais constam no texto original do item. A normalização não infere urgência de casos sem esses sinais.
- A tabela de lote direto agora descarta prosa externa à tabela, mantendo as linhas validadas e o texto original. Adicionado teste unitário que injeta deliberadamente a classificação errada e prosa de workspace, verificando a correção e a saída limpa.
- Commits de código/teste: `d5af1f6`, `7576220`, `535a537`. Aguardar Actions no HEAD mais recente antes de considerar a correção validada.
- Nenhuma migration, alteração de banco, chamada a Production ou mudança de função serverless foi realizada.
- Pendência operacional identificada: `.github/workflows/preview-http-tests.yml` ainda depende de deployment/segredos Vercel. Deve ser separado do gate obrigatório; a validação operacional deve permanecer baseada em GitHub Actions e testes sem depender do Preview.
