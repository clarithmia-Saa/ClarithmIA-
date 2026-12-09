# Estratégia comercial — confiança, automação e monetização enterprise

**Status:** ideia comercial registrada para avaliação futura; não implementada.  
**Registrado em:** 2026-12-09  
**Escopo:** ClarithmIA — SaaS global de coleta, análise e inteligência de feedbacks.

> **Nota de validação:** os números de adoção, confiança, ROI, preços de mercado e custos de API abaixo foram fornecidos como referências preliminares. Não devem ser publicados em páginas comerciais, usados como garantias ou convertidos diretamente em preços definitivos sem checagem das fontes, metodologia, data, moeda, região, impostos, limites de uso e condições contratuais. Algumas referências podem ser estimativas de terceiros ou benchmarks de fornecedores.

## 1. Tese central: automação gradual com supervisão proporcional ao risco

A hipótese estratégica é que empresas aceitam melhor IA quando a autonomia é proporcional à complexidade e ao risco reputacional do atendimento. A ClarithmIA deve posicionar a IA como copiloto por padrão e permitir automação autônoma apenas dentro de políticas configuradas pelo gestor.

### Níveis sugeridos de confiança

| Nível | Casos típicos | Comportamento recomendado |
|---|---|---|
| Baixo risco | FAQ simples, agradecimentos, elogios, dúvidas operacionais com resposta conhecida | Pode permitir resposta automática após configuração e testes |
| Risco intermediário | Reclamações comuns, avaliações neutras, problemas sem impacto crítico | Gerar rascunho e solicitar aprovação humana por padrão; automação opcional com regras |
| Alto risco | Nota 1–2, sentimento muito negativo, ameaça jurídica, privacidade, segurança, crise, bug crítico ou pedido de reembolso sensível | Bloquear envio automático e encaminhar para revisão humana |

A classificação não deve depender apenas da nota ou do sentimento. Deve considerar urgência, intenção, categoria, confiança do modelo, contexto, política da empresa e sinais de crise. Se a classificação estiver ausente, ambígua ou com baixa confiança, o comportamento seguro é não enviar automaticamente.

## 2. Padrão de produto: Inbox como copiloto

- A análise automática, pontuação, categorização, identificação de urgência e rascunho de resposta são recursos centrais do Inbox.
- O rascunho é a entrega padrão: o operador revisa, edita e aprova.
- A resposta automática é uma capacidade separada, opcional e explicitamente ativada pelo administrador.
- Oferecer regras configuráveis por canal, marca, idioma, categoria, nota, sentimento, confiança e horário.
- Manter trilha de auditoria: feedback de origem, classificação, versão/modelo, política aplicada, rascunho, alterações humanas, aprovador e resultado do envio.
- Permitir desligamento imediato da automação por workspace, integração ou canal.
- Não prometer prevenção absoluta de erros; comunicar controles, limites e supervisão.

### Trava de reputação (ideia comercial)

Posicionar como diferencial enterprise: políticas de segurança que bloqueiam respostas automáticas em crises e casos sensíveis, encaminhando-os ao Inbox humano. Exemplos de regra inicial: responder automaticamente apenas avaliações positivas de 4–5 estrelas e perguntas frequentes de baixa complexidade, desde que a confiança e as demais condições estejam acima dos limites definidos.

A nota de estrelas é um sinal, não uma autorização suficiente por si só. Um elogio pode conter uma questão sensível; uma avaliação positiva pode conter dados pessoais ou uma solicitação que exige ação humana.

## 3. Hipóteses de adoção e confiança — validar antes de usar em marketing

O material de pesquisa fornecido sugere:
- adoção de agentes de IA em produção por aproximadamente 62%–66% de grandes organizações de atendimento, com comparação indicada de 39% no ano anterior;
- maior aceitação para triagem, classificação e respostas simples;
- menor confiança em reclamações graves, crises e situações com risco de marca;
- estimativas de frustração de consumidores com bots mal calibrados em torno de 64%;
- referência a uma pesquisa Gartner segundo a qual 4% dos líderes de atendimento teriam atingido o ROI esperado de iniciativas de IA.

Esses valores são **alegações de pesquisa ainda não verificadas nesta documentação**. Antes de reutilizar, localizar o estudo primário, conferir população/amostra, data, pergunta, região e definição de “agente em produção” e “ROI esperado”. Não generalizar um dado de uma amostra para todas as grandes empresas.

Fontes indicadas pelo material recebido:
- https://azeon.ai/blog/state-of-ai-customer-service/
- https://www.mckinsey.com/capabilities/quantumblack/our-insights/the-state-of-ai
- https://www.gartner.com/en/newsroom/press-releases/2026-11-04-gartner-survey-reveals-just-4-percent-of-customer-service-leaders-have-achieved-the-expected-roi-of-their-ai-initiatives
- https://coworker.ai/blog/ai-customer-service-statistics

## 4. Benchmarks comerciais fornecidos — não são preços aprovados da ClarithmIA

O material recebido sugere as seguintes faixas de referência global:

| Modelo | Faixa indicativa citada | Observação |
|---|---:|---|
| Resolução por IA (outcome-based) | US$ 0,50–2,00 por atendimento resolvido; também foi citado US$ 0,99–2,00 | Confirmar preço atual, definição de resolução e cobrança por canal |
| Copiloto para agentes | US$ 30–50 por usuário/mês | Confirmar se é adicional à licença base |
| Pacotes enterprise | US$ 500–5.000+ por mês | Depende de volume, integrações, suporte e SLA |
| Créditos/interações SMB e mid-market | US$ 0,05–0,40 por interação | Distinguir mensagem, ticket, feedback e resolução |

Referências indicadas:
- https://www.intercom.com/learning-center/zendesk-pricing
- https://heeya.fr/en/blog/how-much-does-an-ai-chatbot-cost-2026
- https://aissist.io/industries/cost-benchmark-of-ai-service
- https://www.dragapp.com/blog/state-of-ai-support/
- https://www.intercom.com/learning-center/intercom-pricing

**Atenção:** benchmarks de terceiros não são necessariamente comparáveis. Confirmar moeda, plano, região, período, cobrança por resolução versus mensagem, taxas adicionais, mínimo contratual e condições enterprise diretamente nas páginas oficiais dos fornecedores.

## 5. Hipótese de empacotamento e monetização da ClarithmIA

### Plano base / Pro — análise e copiloto
Possível inclusão na mensalidade:
- pontuação e classificação de feedbacks;
- detecção de sentimento, categoria e urgência;
- rascunhos de resposta no Inbox;
- Chat Assistente;
- relatórios e exportações, sujeitos a limites de volume.

Faixa inicial para testar disposição a pagar: **US$ 49–299/mês**, variando por volume de feedbacks, integrações, assentos e capacidade. Não é preço aprovado.

### Add-on de Piloto Automático
Cobrar separadamente por créditos de respostas efetivamente enviadas, com limites e proteções configuráveis. Exemplos hipotéticos recebidos:
- 500 respostas por US$ 49;
- 2.500 respostas por US$ 199.

Esses exemplos equivalem a aproximadamente US$ 0,098 e US$ 0,0796 por resposta, respectivamente. São hipóteses para pesquisa de preço, não uma tabela comercial final. Definir claramente o que consome crédito (tentativa, resposta enviada, resposta entregue ou resolução confirmada), como lidar com falhas/retries e se créditos expiram.

### Enterprise
Avaliar contratos customizados para múltiplas marcas/workspaces, maior volume, controles de governança, auditoria, integrações, suporte e SLAs. Faixa de US$ 500–5.000+ mensais é apenas uma referência preliminar fornecida, não compromisso de preço.

## 6. Margem: medir custo real antes de prometer 85%–90%

A estimativa recebida de US$ 0,0002–0,001 por feedback analisado/respondido e margens brutas de 85%–90% deve ser tratada como hipótese. O custo real depende de:
- modelo e versão efetivamente utilizados;
- tokens de entrada e saída, contexto histórico e tamanho do rascunho;
- chamadas por feedback, retries, cache e processamento em lote;
- multimodalidade, embeddings e ferramentas auxiliares;
- limites gratuitos, preço regional e alterações do fornecedor;
- infraestrutura, armazenamento, observabilidade, suporte e custos de integrações.

Medir custo médio e percentis por tarefa/tenant, custo por feedback analisado, por rascunho, por resposta enviada e por resolução confirmada. Estabelecer limites de orçamento e alertas por workspace. Nunca basear a precificação em uma tarifa de modelo presumida ou em uma oferta gratuita sujeita a mudanças.

## 7. Regras de segurança e governança para resposta autônoma

1. Rascunho com aprovação humana é o padrão inicial.
2. Resposta autônoma exige opt-in explícito do administrador e configuração por canal.
3. Bloquear automaticamente casos jurídicos, privacidade, segurança, ameaças, crise, reclamações graves e baixa confiança.
4. Em caso de dúvida, falha de classificação, timeout ou ausência de política, não enviar; encaminhar para revisão.
5. Exigir fonte factual autorizada para status de pedido, reembolso, prazos, políticas e afirmações específicas da empresa.
6. Não inventar compensações, promessas, prazos, causas de falha ou ações já executadas.
7. Registrar decisão, evidências, política aplicada e resultado para auditoria.
8. Oferecer limites de volume, orçamento, taxa de envio e kill switch.
9. Implementar testes com dados sintéticos e revisão humana antes de ativar em produção.
10. Avaliar requisitos de GDPR/LGPD, retenção, base legal, contratos de tratamento, transferências internacionais e políticas dos provedores antes de processar dados reais.

## 8. Questões comerciais em aberto

- Segmento inicial: empresas de aplicativos/SaaS, e-commerce, agências com múltiplas marcas ou negócios locais.
- Estratégia de moeda: USD global desde o início ou preços localizados (por exemplo, BRL no Brasil).
- Métrica de cobrança: feedback analisado, assento, interação, resposta enviada ou resolução verificada.
- Limites incluídos por plano, excedentes, rollover e validade de créditos.
- Quais controles de governança serão padrão e quais serão recursos enterprise.
- Como demonstrar ROI com métricas verificáveis: tempo economizado, tempo de primeira resposta, taxa de aprovação de rascunhos, taxa de resolução e satisfação do cliente.

## 9. Frases comerciais em avaliação

- “Automação quando é seguro. Pessoas quando realmente importa.”
- “Transforme feedback em inteligência — sem colocar a reputação da sua marca no piloto automático.”
- “Seu copiloto para cada feedback. Seu controle para cada resposta.”
- “IA que sabe quando responder e quando chamar uma pessoa.”

**Próximo passo futuro:** validar as fontes primárias e entrevistar clientes dos segmentos prioritários; só então transformar as hipóteses em posicionamento, planos e tabela de preços.
