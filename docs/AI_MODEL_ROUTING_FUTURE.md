# Estratégia futura de roteamento de IA por função

**Status:** ideia em espera — não implementar nesta fase.  
**Origem:** proposta registrada durante o desenvolvimento do ClarithmIA.  
**Objetivo:** reduzir custo e latência sem sacrificar precisão, qualidade de linguagem, segurança e confiabilidade.

## Visão geral

A proposta é evoluir do provedor único para uma arquitetura de roteamento por função. Cada tarefa seria encaminhada ao modelo mais adequado considerando custo, latência, precisão em JSON/Structured Outputs, qualidade de escrita, janela de contexto, multimodalidade e requisitos de proteção de dados.

O ClarithmIA atende equipes de empresas, criadores de conteúdo e usuários comuns em diferentes países. As tarefas de IA incluem chat assistente, classificação e pontuação de feedbacks, geração de rascunhos de resposta, análises, relatórios e consolidação de históricos.

A arquitetura deverá manter uma camada interna de abstração de provedores, contratos de saída validados, limites de custo por tarefa, telemetria e fallback controlado. Não acoplar a lógica do produto diretamente a um fornecedor.

## Ranking preliminar de modelos e papéis propostos

> **Importante:** nomes, versões, preços, tamanhos de contexto, descontos, disponibilidade regional, garantias contratuais e recursos abaixo foram registrados como hipóteses da proposta recebida. Não foram verificados e não devem ser tratados como especificações atuais nem usados em orçamento ou implementação antes de pesquisa e testes.

| Posição | Modelo proposto | Papel ideal | Contexto indicado na proposta | Custo estimado indicado (1M tokens, entrada/saída) | Justificativa proposta |
|---|---|---|---:|---:|---|
| 1 | Gemini 2.5 Flash-Lite (Google) | Motor econômico principal / classificação do Inbox | 1.048.576 | US$ 0,10 / US$ 0,40 | Custo-benefício, multimodalidade e processamento em lote |
| 2 | GPT-6 (material original o denomina “GPT-6 Luna”; nome comercial a confirmar) | Chat Assistente e rascunhos de resposta | ~1.000.000 | US$ 0,10 / US$ 0,50 | Fluidez multilíngue, tool calling e saídas estruturadas |
| 3 | GLM-5.3 Flash (Z.ai) | Análise em massa e pontuação do Inbox | 1.000.000 | US$ 0,15 / US$ 0,50 | Processamento de grandes volumes e custo previsível |
| 4 | DeepSeek-V4.1 Flash | Relatórios e consolidação histórica | 1.000.000 | US$ 0,15 / US$ 0,60 | Cache e análise de históricos extensos |
| 5 | Claude 4.5 Haiku (Anthropic) | Respostas automáticas críticas, hipótese de recurso pago | 200.000 | US$ 0,80 / US$ 4,00 | Tom de voz, empatia e aderência a regras de marca |

## Distribuição funcional proposta

### 1. Gemini Flash-Lite — classificação econômica do Inbox

Possíveis tarefas:
- Classificar feedbacks recebidos.
- Atribuir score de sentimento de 1 a 10.
- Extrair categorias, tags, urgência e intenção.
- Produzir rascunhos de resposta quando a qualidade for suficiente.
- Processar lotes por Batch API quando a latência imediata não for necessária.

Avaliar também entrada multimodal para anexos enviados por usuários, como imagens, capturas de tela, áudio e PDFs, desde que o fluxo de ingestão e os formatos sejam suportados.

### 2. GPT-6 — Chat Assistente e rascunhos

Possíveis tarefas:
- Chat lateral do painel.
- Orientação contextual ao usuário.
- Tool calling para consultar dados e acionar funções do produto.
- Preparação de JSON estruturado com filtros e dados necessários para exportações.
- Rascunhos multilíngues de respostas no Inbox.

O nome exato do modelo, endpoint, preço, contexto e disponibilidade comercial precisam ser confirmados antes de qualquer integração.

### 3. GLM Flash — processamento em massa

Possíveis tarefas:
- Importação histórica inicial durante onboarding.
- Análise de milhares de avaliações.
- Consolidação de grandes volumes de feedback.
- Processamento assíncrono e em lotes para evitar sobrecarregar o chat e os limites de execução.

### 4. DeepSeek Flash — relatórios gerenciais

Possíveis tarefas:
- Relatórios executivos com históricos de semanas ou meses.
- Cruzamento de indicadores agregados.
- Resumos semanais e mensais.
- Reutilização de contexto por cache, se a API e a política de retenção oferecerem essa possibilidade.

### 5. Claude Haiku — qualidade de respostas automáticas

Hipótese para uma funcionalidade de maior valor agregado:
- Gerar respostas finais com aderência rigorosa ao tom de voz da marca.
- Lidar com feedbacks sensíveis, clientes insatisfeitos e situações delicadas.
- Aplicar limites rígidos e validação adicional antes de qualquer envio.

Esta hipótese não autoriza implementar ou depender de funcionalidades pagas nesta fase. Deve ser reavaliada apenas quando houver modelo comercial, margem e disponibilidade que justifiquem o custo.

## Princípios de arquitetura e economia

### A. Não gerar arquivos inteiros por tokens

A IA deve retornar apenas dados estruturados, por exemplo JSON validado, contendo filtros, métricas, agrupamentos, textos e configurações necessárias. O backend do ClarithmIA monta os arquivos usando código determinístico.

Formatos considerados: CSV, XLSX, PDF e apresentações. A composição visual, paginação, tabelas e gráficos devem permanecer sob controle do gerador próprio do produto, evitando gastar tokens de saída com marcação e estrutura de arquivo.

### B. Uma chamada por lote no Inbox

Quando chegarem vários feedbacks do mesmo workspace, agrupar os registros em uma requisição sempre que isso respeitar os limites de contexto e latência. Solicitar um array JSON com campos padronizados, por exemplo:
- `score`
- `sentiment`
- `category`
- `tags`
- `urgency`
- `draft_reply`

Validar cada item e sua correspondência ao registro de origem. Se o lote exceder limites, dividir em lotes menores e controlados. Não assumir que batching reduz sempre o custo em 70%; medir o resultado real por token, latência e taxa de erro.

### C. Trava de segurança para resposta automática

Antes de enviar uma resposta automaticamente:
- Bloquear envio automático em feedback com score muito baixo (ex.: 1) ou sinal de crise, ameaça, risco jurídico, segurança ou vulnerabilidade.
- Encaminhar esses casos para aprovação humana no Inbox.
- Validar idioma, tom de voz, políticas da empresa, fatos citados e ausência de promessas não autorizadas.
- Registrar a decisão, versão do rascunho, regra aplicada e eventual aprovação.
- Permitir que a empresa desative o envio automático.

A pontuação da IA não deve ser o único mecanismo de segurança. Aplicar regras determinísticas e escalonamento humano.

## Privacidade, conformidade e governança global

A proposta menciona GDPR, LGPD, SOC 2, Zero Data Retention e processamento em regiões dos EUA/Europa. Essas características não devem ser presumidas a partir do nome do modelo ou do preço.

Antes de aprovar qualquer fornecedor, verificar:
- DPA e papel de controlador/processador.
- Uso ou não dos dados para treinamento e condições de opt-out.
- Retenção, logs, backups e opções reais de Zero Data Retention.
- Subprocessadores e transferências internacionais.
- Residência e região efetiva de processamento.
- Certificações e escopo de auditoria aplicáveis.
- Exclusão de dados, resposta a incidentes e controles de acesso.
- Compatibilidade com GDPR, LGPD e demais leis relevantes aos mercados atendidos.

A escolha de fornecedor deve considerar o contrato e a configuração efetivamente disponíveis ao ClarithmIA, não apenas declarações gerais de marketing.

## Plano futuro de avaliação antes de ativar roteamento múltiplo

1. Confirmar nomes e versões atuais dos modelos e APIs.
2. Revalidar preços de entrada, saída, cache e batch, além de limites e janelas de contexto.
3. Criar um conjunto de avaliação anonimizado e representativo de feedbacks multilíngues.
4. Comparar modelos em JSON válido, precisão de score, classificação, consistência, tom de voz, alucinação, latência e custo por tarefa concluída.
5. Testar lotes com diferentes tamanhos e medir custo real, taxa de falha e tempo de processamento.
6. Testar respostas delicadas com revisão humana e regras de bloqueio.
7. Implementar roteamento gradual, observabilidade, limites de orçamento e desligamento por provedor.
8. Manter o provedor atual como configuração simples enquanto os modelos alternativos não demonstrarem vantagem mensurável.

## Perguntas comerciais para uma etapa futura

- Quais formatos serão oferecidos para exportação: PDF estilizado, Excel/CSV, apresentações ou outros?
- O uso de IA será cobrado por créditos/tokens ou incluído em planos mensais?
- Quais recursos serão incluídos em cada plano e quais limites evitarão consumo imprevisível?

## Critério para aprovar cada integração de IA

**Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?**

Além disso, cada novo fornecedor precisa demonstrar vantagem mensurável em qualidade, latência, custo ou conformidade, sem criar complexidade operacional desproporcional.

## Relação com a implementação atual

Esta documentação é uma ideia em espera. Não altera a decisão operacional vigente nem autoriza novas integrações. A migração atual para Gemini como provedor único continua sendo uma etapa separada; o roteamento multi-modelo só deve ser retomado após estabilização, testes e avaliação de custo/qualidade.
