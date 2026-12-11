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
- Preços oficiais consultados em 11/12/2026: Gemini 3.5 Flash-Lite (modelo padrão atual) Standard: US$ 0,30/1M tokens de entrada e US$ 2,50/1M tokens de saída; Gemini 3.1 Flash-Lite: US$ 0,25 e US$ 1,50, respectivamente. A alternativa 3.1 é nominalmente mais barata, mas não foi ativada sem avaliação de qualidade, confirmação de acesso e revisão de termos de privacidade. A tabela oficial informa uso de conteúdo para melhoria do produto no Free Tier; isso exige cautela com feedbacks empresariais/confidenciais. Valores e condições podem mudar; custo estimado em runtime segue desativado até configuração de tarifas exatas para o modelo.
- Não há medição real de custo nem comparação ao vivo de modelos sem credenciais, modelos alternativos autorizados e preços configurados. Não declarar economia percentual nem custo real antes disso.
- Não configurar um modelo alternativo sem confirmar disponibilidade, limites, termos de tratamento de dados e custo vigente.
- Nenhum dado sintético deve ser copiado para o banco principal.

## Próximas entregas da Fase 2
1. Instrumentar tokens de entrada/saída, latência, tentativas e modelo efetivamente usado; custo estimado deve ficar nulo quando não houver preço configurado.
2. Adicionar benchmark comparativo sintético em PT/EN/ES, incluindo casos críticos, ambíguos e mensagens curtas.
3. Comparar qualidade entre modelos com chamadas controladas e corpus sintético, após confirmar acesso e limites dos modelos alternativos; manter essa avaliação desligada no CI padrão para não gerar consumo externo.
4. Documentar preço, qualidade, limites e política de dados de cada modelo habilitado.
5. Validar GitHub Actions; somente após aprovação sincronizar qualquer alteração de schema/funcionalidade de banco do projeto TEST `gzxvyfhaxeyurdkqdvwm` para Production `tawvmtfqvcniaoqovpzq`, preservando dados reais e sem copiar fixtures.

## Critério de avanço
Não avançar para a Fase 3 (cache) até que roteamento, qualidade, instrumentação, testes e validação CI estejam concluídos. A Fase 2 permanece em andamento.
