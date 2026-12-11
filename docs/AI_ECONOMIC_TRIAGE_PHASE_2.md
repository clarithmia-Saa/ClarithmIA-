# ClarithmIA — Fase 2: Triagem econômica de IA

Branch de trabalho: `test/vercel-multitenant`

## Objetivo
Reduzir o custo de análise sem degradar a qualidade, mantendo decisões de risco, ambiguidade e impacto operacional em rotas conservadoras. A triagem inicial é determinística e não cria uma chamada adicional ao provedor.

## Implementado nesta etapa
- O adaptador Gemini agora respeita `options.model`; antes ignorava a seleção explícita e usava somente `GEMINI_MODEL` ou o padrão.
- Classificador determinístico `classifyFeedbackComplexity` com níveis `simple`, `standard` e `complex`.
- Sinais críticos (segurança, exposição de dados, fraude e risco legal) e alto impacto operacional nunca seguem pela rota econômica.
- Texto ambíguo/contrastante fica na rota standard; textos extensos e múltiplos sinais de problema seguem para complex.
- Variáveis opcionais:
  - `GEMINI_ECONOMY_MODEL`: modelo econômico para casos simples.
  - `GEMINI_MODEL`: modelo padrão para casos standard.
  - `GEMINI_SPECIALIZED_MODEL`: modelo mais capaz para casos complexos.
- Se as variáveis opcionais não estiverem configuradas, mantém-se o modelo padrão atual; não se presume que modelos diferentes estejam disponíveis ou tenham preço inferior.
- A classificação, confiança e razão do roteamento são persistidas em `feedback.analysis_details.processingRouting`, sem armazenar prompts ou duplicar o texto do feedback.
- Testes sintéticos cobrem roteamento, sinais críticos, ambiguidade, textos longos e seleção explícita de modelo.

## Limitações e salvaguardas
- A triagem é heurística, não um modelo semântico; falsos negativos e falsos positivos são possíveis. Casos não reconhecidos permanecem na rota standard.
- O classificador não substitui a classificação final de urgência da análise.
- A resposta da API registra tokens de entrada/saída/total quando o provedor os fornece, latência, tentativas, provedor e modelo efetivos.
- Custo estimado é calculado somente quando existem tarifas de entrada e saída configuradas para o identificador exato do modelo (`<PROVIDER>_<MODEL>_INPUT_USD_PER_MILLION_TOKENS` e `_OUTPUT_USD_PER_MILLION_TOKENS`). Sem ambos, o custo permanece `null`; não se usa tarifa genérica de provedor.
- O benchmark offline cobre PT/EN/ES com casos simples, ambíguos, negativos e críticos. Ele mede a triagem determinística, não substitui uma comparação de qualidade entre LLMs.
- Não há preço validado nem comparação em produção registrada nesta etapa. Tarifas e termos devem ser confirmados na documentação oficial e no contrato efetivamente aplicável à chave/projeto antes de configurar valores de custo.
- Não há medição real de custo nem comparação ao vivo de modelos sem credenciais, modelos alternativos autorizados e preços configurados. Não declarar economia percentual nem custo real antes disso.
- Não configurar um modelo alternativo sem confirmar disponibilidade, limites, termos de tratamento de dados e custo vigente.
- Nenhum dado sintético deve ser copiado para o banco principal.

## Próximas entregas da Fase 2
1. Instrumentação implementada: tokens de entrada/saída/total, latência, tentativas, provedor/modelo e custo estimado nulo quando não houver preço configurado.
2. Benchmark offline implementado em PT/EN/ES, incluindo casos críticos, ambíguos, negativas curtas e mensagens simples; a regressão específica passou no Actions run 198.
3. Comparar qualidade entre modelos com chamadas controladas e corpus sintético, após confirmar acesso e limites dos modelos alternativos; manter essa avaliação desligada no CI padrão para não gerar consumo externo.
4. Documentar preço, qualidade, limites e política de dados de cada modelo habilitado.
5. CI geral validada no rerun do Actions run 2616 (lint, typechecks, testes API, segurança/RLS, build e benchmarks Knowledge TEST/PRIMARY aprovados). A regressão AI Engine run 198 também aprovada. Nenhuma migration/schema foi necessária: as métricas usam `analysis_details` existente. Consultas atuais confirmaram zero registros em `public.feedback` nos dois projetos, então não havia conteúdo a sincronizar nesta etapa.

## Pendências para conclusão integral
- Executar comparação de qualidade/custo com pelo menos um modelo alternativo real e autorizado, usando corpus sintético PT/EN/ES, sem dados de clientes.
- Confirmar no ambiente real a disponibilidade e política de dados do modelo alternativo, limites de uso e preços exatos; não ativar Free Tier para feedback empresarial sem validar privacidade e termos.
- Definir e configurar os modelos de economia/especializado somente após o benchmark comprovar qualidade aceitável e custo menor.
- Verificar a persistência de telemetria em registros reais/sintéticos controlados quando houver feedback de teste disponível; atualmente os dois bancos estão vazios.

## Critério de avanço
A triagem, instrumentação, benchmark offline e CI estão concluídos. A Fase 2 permanece **parcialmente concluída**, bloqueada apenas pela comparação controlada com modelo alternativo e validação de custos/privacidade. Não avançar para a Fase 3 (cache) até resolver essas pendências.
