# Etapa 6 — Qualidade e inteligência das respostas do Motor IA

Status: autorizada em 2026-11-28. Execução na branch `test/vercel-multitenant`.
Production permanece fora do escopo.

## Objetivo

Aumentar a utilidade real das respostas do ClarithmIA: compreender evidências disponíveis, explicar feedbacks individuais e padrões, separar fatos de hipóteses, recomendar próximos passos e gerar arquivos coerentes com a análise.

## Regras que não mudam

- Groq continua como motor operacional central para dados reais, condicionado a `GROQ_API_KEY`, `AI_GROQ_REAL_DATA_ENABLED=true` e confirmação efetiva de ZDR em `AI_GROQ_ZDR_CONFIRMED=true`.
- Gemini não é fallback de dados reais nem recebe texto bruto de feedback. Seu uso complementar pós-sync continua fora do rollout desta etapa até existir contrato minimizado, fila e testes próprios.
- Não inventar métricas, causas, tendências ou capacidades; declarar amostras e limites.
- Preservar isolamento por organização, permissões e redação de dados pessoais.
- Não executar ações externas/destrutivas sem confirmação humana.
- Manter o dispatcher Vercel atual e o limite de 12 Functions; evitar novas funções serverless.
- Trabalhar somente na branch de Preview; não alterar Production.
- Preferir soluções que não adicionem custo fixo ou dependências pagas desnecessárias.

## Entregas em sequência

### 6.1 — Qualidade da análise individual
- Revisar o contrato estruturado de análise e sua apresentação em Detalhes do feedback.
- Tornar explícitos: intenção, evidências, hipótese de causa, impacto potencial, confiança e recomendações.
- Garantir que hipóteses não sejam apresentadas como causas confirmadas e que campos ausentes não pareçam análises concluídas.
- Validar coerência entre escala numérica, percentuais, rótulos e indicadores visuais.
- Testar com exemplos positivos, negativos, mistos e com evidência insuficiente.

### 6.2 — Contexto e raciocínio do Chat IA
Status: implementação inicial concluída na branch de Preview; validação de build e testes em andamento.
- Melhorar a seleção e delimitação dos dados usados em perguntas sobre o workspace.
- Não tratar a amostra recente de até 50 feedbacks como histórico completo.
- Responder sobre registros individuais e padrões com explicações específicas, sem reduzir tudo a contagens genéricas.
- Distinguir fatos observados, hipóteses, recomendações e lacunas de informação.
- Manter conversas gerais sem carregar feedbacks desnecessariamente.

### 6.3 — Relatórios e arquivos
Status: modernização inicial dos Engines implementada na branch de Preview; validação de build e testes pendentes.
- PDF: paginação, layout paisagem para tabelas mais largas, resumo no cabeçalho e preservação de caracteres compatíveis com WinAnsi.
- XLSX: workbook com abas Visão geral e Dados, estilos, filtros automáticos, cabeçalho congelado e largura de colunas adaptada.
- CSV: delimitadores configuráveis (vírgula, ponto e vírgula ou tabulação), BOM UTF-8 opcional, escaping consistente e proteção contra injeção de fórmulas.
- Limites separados por formato: PDF até 10 colunas/20.000 linhas; XLSX até 250 colunas/50.000 linhas; CSV até 250 colunas/50.000 linhas. Payload, memória e tamanho final continuam limitados pelo serviço de artefatos.
- Contrato estruturado de IA ampliado para até 10 colunas e 120 linhas, com resumo executivo anexado ao documento.
- Próximas melhorias ainda necessárias: gráficos reais em PDF/XLSX, relatório PDF narrativo com seções independentes, e CSVs múltiplos/ZIP para datasets separados.
- Fazer o texto da resposta e o arquivo serem consistentes entre si.

### 6.4 — Confiabilidade e eficiência
- Testar erros de provedor, limites de tempo, respostas estruturadas inválidas e falta de evidência.
- Evitar chamadas redundantes e controlar tamanho de contexto e custo de tokens.
- Verificar permissões, isolamento multi-tenant e ausência de dados pessoais nos prompts/exports.
- Executar typecheck, testes relevantes e build; depois validar Preview READY e testes funcionais.

## Critérios de conclusão

1. Análises individuais explicam o feedback sem extrapolar as evidências.
2. Chat IA responde perguntas sobre o workspace com escopo e limitações claros.
3. Resposta conversacional e arquivo solicitado são úteis e consistentes.
4. PDF e XLSX não inventam dados nem omitem limitações.
5. Testes e Preview passam, com o limite de Functions respeitado.
6. Production permanece inalterada.

## Diagnóstico inicial registrado

- O motor já possui um schema rico para intenção, intensidade emocional, hipótese de causa, impacto, recomendações e notas de confiança; a UI de Detalhes já apresenta boa parte desses campos. Portanto, a primeira entrega deve corrigir inconsistências reais de qualidade/representação, não duplicar recursos existentes.
- O Chat carrega uma amostra limitada aos 50 feedbacks mais recentes quando identifica intenção explícita de consulta ao workspace. O prompt já exige declarar que a amostra não é necessariamente todo o histórico; a etapa 6.2 deve preservar e melhorar essa transparência, sem alegar análise global.
- A geração com arquivo já solicita resposta conversacional independente e tabela estruturada; a etapa 6.3 deve validar e aprofundar a qualidade, não recriar o AI Studio ou a biblioteca Reports.
- A análise individual é sob demanda; análise automática de todos os feedbacks e fila Gemini pós-sync continuam fora do escopo imediato e não serão ativadas implicitamente.

## Ideias comerciais anotadas

- Relatórios por área (Produto, Suporte, Engenharia e Liderança), mantendo evidências e limites de amostra.
- Recomendações priorizadas por impacto e urgência com aprovação humana.
- Comparação de períodos e canais quando houver volume e dados suficientes.
- Indicador de confiança e cobertura dos dados como diferencial de transparência.

## Ideias em espera

- Fila de enriquecimento assíncrono para novos feedbacks.
- Clustering entre fontes e busca semântica no workspace.
- Revisor complementar Gemini pós-sync com payload minimizado e fila durável.
- Digest executivo semanal e benchmark anonimizado multilíngue.

## Frase de produto

“Não basta saber o que as pessoas disseram. É preciso entender o que isso significa e o que fazer a seguir.”


## Implementação 6.2 — primeira entrega

- Consultas por ID recuperam exatamente o registro dentro da organização autenticada e preservam a proveniência (registro verificado ou texto informado pelo usuário).
- Consultas gerais do workspace continuam limitadas aos 50 registros mais recentes, mas agora solicitam a contagem exata do workspace via Content-Range quando disponível e informam separadamente total, amostra, completude e intervalo temporal.
- A resposta da API identifica o escopo real: registro individual verificado, texto fornecido pelo usuário, amostra recente ou ausência de dados carregados.
- O contexto mantém os marcadores de proveniência até o prompt; arquivos e snapshots recebem o escopo correto em vez de presumir sempre “últimos 50”.
- Conversas gerais continuam sem consulta ao banco de feedbacks.


## Implementação 6.3 — Engines (primeira entrega)

- Renderizadores separados por formato com limites próprios, mantendo validação de colunas e chaves.
- XLSX passa a gerar duas abas (Visão geral e Dados), estilos, filtros e primeira linha congelada.
- CSV aceita delimitador configurável e BOM opcional; células são escapadas conforme o delimitador e fórmulas potencialmente executáveis são neutralizadas.
- PDF suporta até 10 colunas, alterna para paisagem quando há mais de cinco colunas, mantém paginação e codifica caracteres Windows-1252/WinAnsi compatíveis em vez de remover todos os acentos.
- Metadados de título, resumo e data de geração são encaminhados ao renderizador.
- Testes de renderer atualizados para cobrir multi-sheet XLSX, CSV com vírgula e acentos no PDF.


### Correção de latência — relatórios estruturados (2026-11-29)

- Geração de artefatos passa a usar modelo Groq mais leve por padrão (openai/gpt-oss-20b), configurável por GROQ_ARTIFACT_MODEL; análises individuais e chat comum mantêm o modelo central configurado.
- Limite da saída estruturada de relatórios reduzido para 2.600 tokens, com até 8 colunas e 60 linhas para evitar respostas longas/truncadas.
- A chamada continua usando o mesmo deadline da requisição e a mesma política ZDR; nenhum fallback Gemini para dados reais, nenhuma nova Function e nenhuma mudança em Production.
- Aumentar o timeout global não foi escolhido: o gargalo foi tratado reduzindo a carga de geração sem comprometer o orçamento de execução da função.


### Correção completa do renderer PDF — 2026-11-29

- Corrigida a dupla codificação de texto: o wrap agora trabalha com Unicode original e a conversão para WinAnsi acontece uma única vez na escrita do operador PDF. Isso evita exibir sequências octais literais no lugar de acentos.
- Corrigidos os limites dos objetos de texto PDF: cada trecho textual abre/fecha seu próprio BT/ET, mantendo comandos gráficos fora dos objetos de texto.
- Cabeçalho executivo redesenhado com título, resumo, quantidade de registros e data de geração; cabeçalho da tabela é repetido nas páginas seguintes; rodapé mostra paginação.
- A altura e largura do relatório são calculadas pela quantidade de colunas, com quebra de texto antes da codificação final e paginação sem descartar linhas.
- Testes de regressão reforçados para acentos em português, prevenção de dupla codificação e paginação.
- Gráficos e indicadores agregados só serão renderizados quando existirem métricas numéricas verificadas no contrato de entrada; o renderer não estima nem inventa contagens a partir de texto.


### Correção de confiabilidade — análise e exportação desacopladas (2026-11-29)

- A geração do relatório não exige mais que o Groq produza simultaneamente uma análise longa e uma tabela JSON extensa em uma única saída limitada por tokens.
- A resposta conversacional é gerada pelo fluxo normal do Chat IA; as linhas de CSV/XLSX/PDF são montadas deterministicamente a partir dos registros já carregados e delimitados pelo escopo da consulta.
- A exportação mantém o limite de 60 registros e inclui resumo explícito quando a consulta representa somente uma amostra, um registro individual, texto informado pelo usuário ou ausência de dados do workspace.
- Falha ao estruturar a tabela deixa de poder truncar a análise conversacional. Os renderizadores continuam responsáveis pela validação e pelos limites próprios de cada formato.
- Erros HTTP do Groq agora preservam, em detalhes técnicos internos, status e mensagem curta retornada pelo provedor, sem incluir chave de API nem conteúdo do feedback.
- Política mantida: sem fallback Gemini para dados reais, sem novas Functions, sem alteração em Production.
- Validação funcional dos três formatos e execução dos testes de API ainda são necessárias antes de marcar a etapa como concluída.


### UX — avisos contextuais de limitações (ideia registrada em 2026-12-09)

- Adotar avisos pequenos, discretos e contextuais junto aos recursos que tenham uma limitação ou diferença relevante, sem bloquear o uso nem sugerir que o recurso está indisponível.
- Caso inicial: no módulo Reports, exibir logo abaixo e em conjunto com o botão de exportação PowerPoint um aviso discreto com detalhes em amarelo e preto, recomendando abrir o arquivo no Google Slides.
- O aviso deve explicar a orientação de compatibilidade de forma objetiva e não alarmista. Manter a exportação PPTX disponível.
- Tratar como melhoria de UX/backlog; não alterar o gerador PPTX nem reabrir a investigação de compatibilidade neste momento.

## Padrão global de visualização executiva de arquivos (autorizado em 2026-12-09)

- Escopo: todo arquivo criado ou exportado pela ClarithmIA, respeitando as capacidades nativas de cada formato e a intenção do módulo de origem.
- Excel (XLSX) segue a Proposta A: painel executivo com gráficos nativos editáveis, indicadores, cores semânticas e dados tabulares preservados.
- PowerPoint (PPTX) segue a Proposta B: apresentação moderna, visual e narrativa; gráficos/visuais executivos devem complementar o conteúdo e variar conforme o pedido e as evidências.
- PDF usa gráficos simples de rosca/pizza, incorporados ao documento, quando existir uma dimensão categórica e contagens verificadas suficientes.
- CSV permanece estritamente tabular, sem gráficos; formatos como DOCX/HTML/PNG só recebem visualizações quando seu renderer e propósito suportarem a representação sem degradar conteúdo.
- Chat IA adapta métricas e visualizações à pergunta, à narrativa e aos campos efetivamente solicitados. Não adicionar KPIs genéricos a documentos cujo objetivo não seja analítico.
- Reports mantém identidade e estrutura de snapshot executivo, período, filtros, métricas agregadas, metodologia e limitações; não é convertido em narrativa do Chat IA.
- Gráficos são omitidos quando não houver dados suficientes, categoria confiável, escala coerente ou espaço legível. Não inferir denominadores, não fabricar séries temporais e não converter percentuais desconhecidos em valores.
- Cores devem diferenciar métricas e categorias com semântica consistente (ex.: sentimento positivo/neutro/negativo; urgência/criticidade), com contraste acessível e detalhes discretos de marca ClarithmIA.
- Preservar dados originais, ordenação e estrutura existentes; gráficos são camada complementar, nunca substituição da base/tabelas.
- Não introduzir dependências ou serviços pagos; preservar isolamento multi-tenant, privacidade/ZDR, limites de payload/memória e o teto de 12 Vercel Functions. Nenhuma migration Supabase é necessária para renderização.
- Implementação inicial em progresso na branch test/vercel-multitenant: gráficos de distribuição nativos no XLSX já existem; novo slide visual no PPTX para distribuições do Reports e dados categóricos/numeráveis do Chat; rosca vetorial de sentimento no PDF. Validar especialmente OOXML, renderização no Excel/PowerPoint/Google Slides e compatibilidade do PDF antes de ampliar tipos de gráfico.
- CSV não recebe visualização por limitação inerente ao formato; manter os dados portáveis e completos.
