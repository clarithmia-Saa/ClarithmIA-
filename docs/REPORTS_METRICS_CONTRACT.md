# Reports — contrato de métricas (Etapa 1)

Status: proposta técnica documentada; aguardando validação das regras de produto antes da implementação.
Escopo: branch `test/vercel-multitenant`.
Data: 2026-11-12.

## 1. Objetivo e princípios

O Reports deve apresentar análises reproduzíveis sobre feedbacks pertencentes exclusivamente à organização autenticada. Os mesmos filtros e a mesma janela temporal devem produzir os mesmos resultados em cards, gráficos e exportações.

Princípios obrigatórios:

- A organização é obtida da sessão autenticada no servidor. Um `organization_id` enviado pelo cliente nunca concede acesso por si só.
- Todas as consultas de feedback são tenant-scoped por `organization_id`, com RLS preservada.
- Datas são interpretadas como instantes ISO-8601 com timezone; a primeira versão agrupa séries em UTC.
- Intervalos usam limite inclusivo no início e exclusivo no fim: `created_at >= from AND created_at < to`.
- Período vazio retorna contagens zero e percentuais sem denominador como `null`, não como zero enganoso.
- Dados legados com `organization_id = 'default'` não são atribuídos automaticamente a clientes.
- Não inferir métricas operacionais que a fonte não registra.
- Dashboard e Reports são produtos analíticos distintos. A RPC `dashboard_analytics` não é considerada contrato do Reports.

## 2. Fontes de dados existentes

### `public.feedback`

Campos relevantes confirmados no schema:

| Campo | Uso no Reports |
|---|---|
| `organization_id` | Isolamento obrigatório por organização |
| `id` | Contagem de registros |
| `source` | Provedor/origem da coleta; filtro de origem |
| `channel` | Canal de atendimento/publicação; distribuição por canal |
| `created_at` | Data do feedback e filtro temporal |
| `received_at` | Data de ingestão; não substitui `created_at` nas métricas de ocorrência |
| `sentiment_label` | Classificação positive/neutral/negative |
| `sentiment_score` | Intensidade/confiança numérica do sentimento; não é rating |
| `rating` | Avaliação numérica de origem; escala ainda não documentada |
| `urgency_level`, `urgency_score` | Priorização de feedback |
| `category`, `topics` | Agrupamentos temáticos |

A tabela também contém conteúdo textual, autor e metadados. Esses campos não devem ser expostos em agregações ou exportações analíticas sem necessidade e autorização específicas.

### `public.integration_sync_runs`

Pode apoiar uma área de qualidade/atualização dos dados (execuções, estado, registros coletados/persistidos e falhas), mas não deve ser misturada com o volume de feedback recebido. Uma execução de sincronização não equivale a um feedback.

## 3. Definições de métricas

### 3.1 Volume total de feedback

- Identificador: `total_feedback`.
- Definição: quantidade de linhas de `feedback` da organização autenticada dentro do intervalo e filtros ativos.
- Fórmula: `COUNT(*)`.
- Data de referência: `created_at`.
- Unidade: feedbacks.
- Comparação: diferença percentual contra o período imediatamente anterior de mesma duração, somente se esse período comparável for solicitado/implementado. Se o período anterior for zero, a variação percentual é `null`; não exibir infinito ou percentual fabricado.

### 3.2 Tendência temporal de volume

- Identificador: `feedback_trend`.
- Definição: contagem diária de feedbacks, separada por sentimento.
- Séries: `total`, `positive`, `neutral`, `negative`.
- Fórmula por dia UTC: contagem de linhas e contagens condicionais por `sentiment_label`.
- Dias sem registros devem aparecer com zero, para não quebrar a continuidade do gráfico.
- A soma de positive + neutral + negative deve ser igual ao total, pois o schema restringe o sentimento a esses três valores.
- Não usar arrays ou séries fixas no frontend.

### 3.3 Distribuição de sentimento

- Identificador: `sentiment_distribution`.
- Categorias: `positive`, `neutral`, `negative`.
- Exibir contagem e percentual por categoria.
- Fórmula: `count(category) / total_feedback * 100`.
- Arredondamento de apresentação: uma casa decimal; cálculos devem usar precisão numérica no backend.
- Se não houver feedback, percentuais são `null` e a interface deve apresentar estado vazio.

### 3.4 Distribuição por canal

- Identificador: `channel_distribution`.
- Agrupamento: campo `channel`, não `source`.
- Exibir contagem e percentual por canal.
- `source` representa o provedor/origem e deve ser um filtro separado; não renomear origem como canal.
- Canais desconhecidos ou novos devem ser preservados como categorias, não descartados por uma lista fixa no frontend.
- Rótulos de apresentação podem ser traduzidos, mas a chave persistida deve permanecer estável.

### 3.5 Urgência

- Identificadores: `high_urgency_count`, `critical_count` e, se necessário, distribuição completa.
- `high_urgency_count`: quantidade com `urgency_level IN ('high','critical')`.
- `critical_count`: quantidade com `urgency_level = 'critical'`.
- A distribuição completa deve contar `low`, `medium`, `high` e `critical`.
- Não chamar esses valores de problemas resolvidos, tickets ou incidentes encerrados.

### 3.6 Avaliação média (métrica candidata, não aprovada)

- Campo de origem: `rating`.
- Só pode ser ativada depois de confirmar a escala, os valores válidos, o significado entre provedores e o tratamento de ratings ausentes.
- Enquanto isso, não calcular média combinando escalas incompatíveis nem converter sentimento em rating.

### 3.7 NPS (bloqueado)

NPS não deve ser publicado na primeira implementação com o schema atual.

Para calcular NPS é necessário confirmar que `rating` é uma pergunta padronizada de recomendação em escala de 0 a 10. Somente após essa confirmação: detratores = 0–6, neutros = 7–8, promotores = 9–10; NPS = percentual de promotores menos percentual de detratores, em pontos na faixa de -100 a +100.

O schema atual não garante essa semântica nem essa escala. Portanto, não usar `sentiment_label`, `sentiment_score` ou uma escala presumida para produzir NPS. O card atual de NPS deve permanecer indisponível/“dados insuficientes” até decisão de produto e validação da origem.

### 3.8 Resolução de problemas (bloqueado)

Não existe, no schema confirmado, entidade de ticket/problema, status de resolução, timestamps de abertura/fechamento, responsável ou vínculo confiável entre feedback e problema resolvido.

Não calcular taxa de resolução, tempo médio de resolução ou variação de problemas resolvidos usando sentimento, urgência ou sincronizações. Essas variáveis não representam resolução.

Para habilitar a métrica, uma etapa futura deverá definir a origem operacional (por exemplo, integração com ferramenta de tickets ou workflow próprio), identificador, estados, timestamps, regras de reabertura e relação com feedback. Essa modelagem exige decisão separada.

## 4. Filtros e contrato temporal

Parâmetros previstos para o futuro endpoint Reports:

- `from`: timestamp ISO-8601 com timezone, obrigatório.
- `to`: timestamp ISO-8601 com timezone, obrigatório e posterior a `from`.
- `source`: filtro opcional por provedor/origem.
- `channel`: filtro opcional por canal.
- `sentiment`: filtro opcional por classificação.
- `category`: filtro opcional por categoria, se a UX precisar.
- `timezone`: UTC na primeira versão; suporte a timezone IANA local exige decisão explícita e testes de horário de verão.

Regras:

- Limite inicial inclusivo e final exclusivo.
- Duração máxima inicial proposta: 366 dias, consistente com a proteção da API Dashboard existente.
- Todos os filtros devem ser aplicados antes de agregar KPIs, séries e distribuições.
- A resposta deve ecoar período e filtros efetivamente aplicados.
- Comparações de período devem usar janelas equivalentes e explicitar o período comparado.

## 5. Contrato de resposta proposto

Formato conceitual (não é implementação):

```json
{
  "period": { "from": "ISO-8601", "to": "ISO-8601", "timezone": "UTC" },
  "filters": { "source": null, "channel": null, "sentiment": null, "category": null },
  "kpis": {
    "total_feedback": 0,
    "positive_percent": null,
    "high_urgency_count": 0,
    "critical_count": 0
  },
  "sentiment": {
    "positive": { "count": 0, "percent": null },
    "neutral": { "count": 0, "percent": null },
    "negative": { "count": 0, "percent": null }
  },
  "channel_distribution": [],
  "trend": [],
  "availability": {
    "nps": "blocked_unverified_rating_scale",
    "problem_resolution": "blocked_missing_resolution_lifecycle"
  }
}
```

O formato final pode evoluir durante a Etapa 2, mas os significados das métricas não podem mudar silenciosamente. Exportações CSV/PDF deverão consumir exatamente os mesmos resultados e filtros da API.

## 6. Segurança, qualidade e comportamento de borda

- Sessão Supabase válida obrigatória.
- Organização derivada da identidade autenticada e membership verificada no servidor/RPC.
- RLS mantida; nenhuma chave service role para leitura analítica do usuário.
- Nenhum dado de outra organização pode influenciar contagens, séries, comparações ou exportações.
- Datas inválidas, intervalo invertido, filtro inválido e intervalo acima do máximo devem gerar erro de validação explícito.
- Período sem dados: contagens zero, percentuais `null`, séries diárias zeradas e estado vazio no frontend.
- Feedback duplicado: a unicidade tenant-scoped de `(organization_id, dedupe_key)` reduz duplicatas de ingestão; o Reports conta cada linha persistida uma única vez.
- Dados sem rating não entram em qualquer métrica de rating; dados com sentimento ausente não são esperados pelo schema atual, mas a implementação deve evitar divisão por zero.
- Logs não devem conter texto de feedback, tokens, emails ou conteúdo pessoal.

## 7. Decisões de produto necessárias

Antes de ativar NPS:
1. Confirmar se todos os conectores usam `rating` com a mesma pergunta e escala 0–10.
2. Definir como tratar provedores com escalas diferentes ou sem rating.
3. Definir se o NPS será agregado entre canais/provedores ou apresentado somente para fontes compatíveis.

Antes de ativar resolução:
1. Escolher a fonte operacional de status (integração de tickets ou workflow ClarithmIA).
2. Definir estados considerados resolvidos, reabertos e cancelados.
3. Definir timestamps válidos e regra de tempo de resolução.
4. Definir vínculo entre ticket/problema e feedback.

Decisões recomendadas para primeira versão:
- Priorizar volume, tendência, sentimento, canais e urgência.
- Manter NPS e resolução como indisponíveis até haver semântica e dados verificáveis.
- Manter timezone UTC na primeira entrega.
- Não introduzir serviço externo pago; usar o banco e infraestrutura já existentes.

## 8. Critérios de aceite da Etapa 1

- [x] Fontes e campos existentes identificados.
- [x] Definições de volume, tendência, sentimento, canal e urgência registradas.
- [x] NPS bloqueado até validação da escala.
- [x] Resolução bloqueada até existir ciclo de vida operacional.
- [x] Filtros, período, timezone e semântica de intervalo documentados.
- [x] Requisitos de isolamento multitenant e estados vazios registrados.
- [ ] Aprovação das decisões de produto pendentes para NPS/resolução, ou confirmação de que ambos ficarão fora da primeira versão.

## 9. Próxima etapa

Etapa 2: desenhar e implementar endpoint/RPC próprios para Reports, respeitando este contrato, com testes de autenticação, isolamento A/B, filtros, agregações, período vazio e limites de datas. Nenhuma migration ou alteração de banco deve ser aplicada sem revisão e autorização específica.


## 10. Escopo da primeira versão (MVP)

A primeira versão funcional do Reports prioriza confiabilidade, desempenho e isolamento multitenant. O MVP inclui:

1. Volume total de feedback no período.
2. Tendência temporal diária, com séries por sentimento.
3. Distribuição de sentimento (contagem e percentual).
4. Distribuição por canal, mantendo origem/provedor como dimensão distinta.
5. Indicadores de urgência (high + critical e critical).
6. Filtros de período, origem, canal e sentimento; categoria poderá ser incluída se a UX exigir.
7. Estados reais de carregamento, vazio e erro; cards e gráficos coerentes.
8. Exportação CSV e PDF somente depois que a API estiver estável, usando os mesmos filtros e resultados da tela.
9. Testes de autenticação, autorização, isolamento entre organizações, filtros, agregações, datas e exportação.

Ficam explicitamente fora do MVP: NPS, média de avaliação sem escala validada, resolução de problemas, SLA, tempo de primeira resposta, previsões, benchmarks entre organizações, relatórios agendados e análises generativas. A interface não deve apresentar valores demonstrativos como se fossem dados reais. Métricas futuras devem aparecer como indisponíveis, em desenvolvimento ou ser ocultadas, conforme decisão de UX.

## 11. Catálogo de funções futuras e recomendadas

Este catálogo registra oportunidades do produto. Registrar uma função aqui não significa que ela esteja implementada, aprovada para uma versão específica ou que sua fonte de dados já exista.

### 11.1 Métricas de experiência e avaliação

| Função futura | Objetivo | Dependências / condição para ativação |
|---|---|---|
| NPS | Medir propensão à recomendação | Pergunta padronizada 0–10, origem e escala validadas; regras de detratores/neutros/promotores |
| CSAT | Medir satisfação após interação | Pergunta de satisfação padronizada, escala e momento da coleta definidos |
| CES | Medir esforço percebido pelo cliente | Pergunta específica e escala consistente |
| Nota média / distribuição de ratings | Resumir avaliações | Normalização por provedor; não misturar escalas incompatíveis |
| Evolução de satisfação | Observar mudanças ao longo do tempo | Histórico consistente e volume mínimo por janela |
| Sentimento por tópico/categoria | Identificar temas com percepção positiva/negativa | Taxonomia consistente e classificação com qualidade monitorada |

### 11.2 Métricas operacionais e resolução

| Função futura | Objetivo | Dependências / condição para ativação |
|---|---|---|
| Problemas resolvidos e taxa de resolução | Medir efetividade operacional | Entidade de ticket/caso, estados e vínculo com feedback |
| Tempo médio/mediano de resolução | Medir velocidade de solução | opened_at, resolved_at, reaberturas e regras de pausa |
| SLA cumprido/violado | Acompanhar compromissos de atendimento | Política de SLA por prioridade/canal, calendário útil e timestamps |
| Tempo de primeira resposta | Medir agilidade inicial | Eventos de mensagem/resposta e timestamps confiáveis |
| Backlog e casos pendentes | Monitorar demanda não encerrada | Estados operacionais, responsáveis e histórico de transições |
| Reabertura e resolução no primeiro contato | Medir qualidade da solução | Histórico de status e eventos de atendimento |
| Carga por equipe/responsável | Apoiar gestão operacional | Atribuição de casos, permissões e histórico de responsáveis |

Não derivar indicadores operacionais de urgência, sentimento ou sync runs. A escolha entre integrar uma plataforma de tickets e criar workflow nativo ClarithmIA é uma decisão futura de arquitetura/produto.

### 11.3 Análises comparativas e segmentação

- Comparação com período anterior equivalente, com diferença absoluta e percentual e tratamento explícito de denominador zero.
- Comparação por canal, origem/provedor, categoria, tópico, prioridade e período.
- Análise por coorte, quando houver identificador e eventos suficientes.
- Distribuição por dia da semana e horário, respeitando timezone escolhido.
- Detecção de picos e variações atípicas, com limiares transparentes e explicáveis.
- Segmentação por produto, unidade, região ou equipe somente quando essas dimensões existirem no modelo e forem autorizadas.
- Benchmarks externos ou entre organizações somente com base legal, opt-in quando aplicável, agregação, anonimização e proteção contra reidentificação. Nunca expor dados de um tenant a outro.

### 11.4 Temas, voz do cliente e inteligência

- Ranking de tópicos recorrentes e evolução de temas.
- Detecção de novos assuntos e mudanças de tendência.
- Agrupamento de feedbacks semelhantes e identificação de causas recorrentes.
- Resumo executivo do período com evidências rastreáveis aos agregados consultados.
- Perguntas em linguagem natural sobre os dados da própria organização.
- Recomendações de ações priorizadas por impacto, frequência e urgência.
- Detecção de sentimento/tópicos com revisão de qualidade, amostragem e possibilidade de correção humana.

Recursos de IA devem ser opcionais, explicar período e filtros considerados, apontar a base quantitativa, não inventar causalidade e respeitar as mesmas permissões tenant-scoped. Texto bruto de feedback não deve ser enviado a serviços externos sem avaliação específica de privacidade, segurança, custo e autorização.

### 11.5 Relatórios, exportações e distribuição

- Exportação CSV e PDF com período, filtros, timezone e data de geração.
- Exportação XLSX, se houver demanda e justificativa de manutenção.
- Relatórios salvos com nome, proprietário e escopo de compartilhamento.
- Agendamento de relatórios e envio por email.
- Alertas configuráveis para picos de feedback negativo, urgência crítica ou mudanças relevantes.
- Compartilhamento por link com expiração, revogação e controle de acesso; nunca usar URL pública previsível para dados privados.
- Modelos de relatórios por objetivo (experiência, canais, reputação, operação).
- API de leitura/exportação para integrações, com autenticação, limites e auditoria.

Agendamento, email, alertas e processamento em background dependem de infraestrutura disponível e análise de custo. Priorizar recursos existentes e manter custo-zero como restrição, sem assumir serviços pagos.

### 11.6 Usabilidade e gestão analítica

- Filtros combináveis e presets de período.
- Drill-down de agregado para registros individuais somente com autorização e minimização de dados.
- Comparação lado a lado de segmentos.
- Relatórios salvos e favoritos.
- Preferência de timezone e idioma por usuário/organização.
- Indicadores de cobertura, atraso de ingestão e última sincronização.
- Explicação contextual de cada métrica (definição, fórmula, fonte e limitações).
- Acessibilidade, responsividade e estados consistentes em todos os gráficos.
- Paginação/limites para consultas detalhadas e grandes intervalos.

### 11.7 Qualidade e observabilidade dos dados

- Painel de saúde das integrações: última execução, sucesso/falha, registros lidos e persistidos.
- Taxa de preenchimento de sentimento, urgência, canal, origem e rating.
- Monitoramento de duplicidade, atrasos e falhas de ingestão.
- Identificação de mudanças de schema e valores inesperados.
- Linhagem da métrica: fonte, filtros, horário de cálculo e versão da regra.
- Testes de reconciliação entre contagens agregadas e registros autorizados.
- Alertas internos para regressões de dados e falhas de sincronização.

Dados de sincronização devem permanecer separados de métricas de feedback. Um painel de qualidade pode relacionar os dois por contexto, mas não somar ou confundir suas unidades.

## 12. Priorização sugerida para evolução

A priorização abaixo é recomendação de planejamento, não promessa de entrega nem autorização para alterar banco/produção.

| Prioridade | Evolução | Pré-requisito principal |
|---|---|---|
| P0 — MVP | Cinco indicadores aprovados, filtros básicos, estados reais e isolamento | Contrato atual e endpoint/RPC testados |
| P1 — Confiabilidade | CSV/PDF reais, comparação de período, timezone configurável, saúde da ingestão | API estável, testes e dados de sync confiáveis |
| P2 — Experiência | Tópicos/categorias avançados, CSAT/CES/NPS e relatórios salvos | Taxonomia e escalas padronizadas |
| P3 — Operação | Tickets, resolução, SLA, backlog e tempos de atendimento | Modelo operacional ou integração de tickets |
| P4 — Inteligência | Anomalias, resumos e perguntas em linguagem natural | Qualidade, rastreabilidade, avaliação de IA, privacidade e orçamento |
| P5 — Ecossistema | Agendamento, alertas, API externa e benchmarks seguros | Infraestrutura, controles de acesso, auditoria e análise de custo |

## 13. Requisitos transversais para todas as versões

- **Multitenancy:** organização sempre derivada e validada no servidor; isolamento em consultas, cache, exportações, tarefas agendadas e logs.
- **Permissões:** definir papéis para visualizar, exportar, configurar e compartilhar relatórios; não presumir que todo membro pode exportar dados.
- **Privacidade:** minimização de dados, retenção adequada, exclusão/anonimização conforme política aplicável e proteção de dados pessoais.
- **Segurança:** RLS, validação de entrada, limites de consulta, proteção contra enumeração e auditoria de ações sensíveis.
- **Consistência:** cards, gráficos, exportações e APIs usam a mesma regra versionada de cálculo.
- **Desempenho:** paginação, limites temporais, índices justificados por consulta e cache segregado por organização e filtros.
- **Observabilidade:** erros e métricas técnicas sem registrar tokens, texto sensível ou conteúdo pessoal.
- **Custo:** preferência por recursos já contratados/disponíveis; nenhuma dependência paga nova sem análise e autorização.
- **Acessibilidade e UX:** unidades, definições, períodos, timezone, estados vazios e limitações sempre claros.
- **Governança:** mudanças em fórmulas precisam de documentação, testes de regressão e identificação da versão da métrica.

## 14. Registro de decisões de escopo

- [x] NPS registrado como função futura, fora do MVP, até validação da escala.
- [x] Resolução de problemas registrada como função futura, fora do MVP, até existir ciclo de vida operacional.
- [x] Média de rating registrada como candidata, condicionada à normalização.
- [x] CSAT, CES, SLA, primeira resposta, backlog e demais métricas operacionais registrados como possibilidades futuras.
- [x] Comparações, segmentação, temas, inteligência, relatórios salvos, agendamento, alertas e API registrados no roadmap.
- [x] Qualidade de dados, permissões, privacidade, auditoria, acessibilidade e custo registrados como requisitos transversais.
- [x] MVP limitado às cinco métricas aprovadas, sem dados fictícios.
- [ ] Cada função futura deverá passar por priorização e definição própria antes de implementação.


## 16. Expansão de cobertura analítica e exportações — dezembro/2026

A consulta Reports foi ampliada na branch de teste para expor dimensões já armazenadas em `public.feedback`, sempre após os filtros tenant-scoped e temporais existentes:

- `source_distribution`: provedor/origem da coleta, separado de canal.
- `category_distribution`: distribuição por categoria persistida.
- `topic_distribution`: distribuição de tópicos a partir do array JSON; a contagem é de feedbacks distintos por tópico (um feedback com o mesmo tópico repetido conta uma vez).
- `data_coverage`: quantidade com `rating` e com `analysis_details`, além de quantidades ausentes.

Limites semânticos:
- Cobertura de `rating` não é nota média, CSAT ou NPS. A escala e a pergunta continuam sem validação.
- Presença de `analysis_details` indica disponibilidade de análise estruturada, não satisfação nem qualidade garantida.
- Não converter `sentiment_score` ou `confidence` em satisfação.
- Não usar `received_at` como data de ocorrência. A tendência permanece baseada em `created_at`.
- Não inferir resolução, SLA, tempo de resposta ou backlog a partir de urgência/sync.

Os exports Reports (CSV/XLSX/PPTX/PDF) devem incluir essas dimensões quando presentes no snapshot. O XLSX mantém gráficos nativos editáveis e formata percentuais somente nas linhas de distribuição; contagens absolutas continuam inteiras. O PPTX usa denominador do grupo para percentuais e omite tendência inconsistente quando a soma diária não reconcilia com o total do snapshot. O PDF apresenta sentimento e distribuições adicionais com barras vetoriais, sem inventar valores.

A migration de expansão é uma atualização da RPC existente e não altera schema/tabelas. Aplicar primeiro no Supabase TEST e validar SQL/RLS real antes de sincronizar PRIMARY. Não considerar a expansão operacionalmente disponível até aplicação e validação nos dois ambientes.

## 15. Implementação da Etapa 2 — primeira entrega do backend

Status desta revisão: implementação inicial versionada na branch `test/vercel-multitenant`; migration ainda não aplicada ao banco e validação CI pendente.

### 15.1 Endpoint

- Rota: `GET /api/reports`.
- Implementação: `api/reports.ts` e `server/functions/reports.ts`.
- Exige sessão Supabase real; credencial interna não substitui sessão de usuário.
- A organização é resolvida por `requireSourcesAuth` a partir da membership autenticada; o cabeçalho `x-organization-id` apenas seleciona uma organização à qual o usuário já pertence.
- A chamada RPC usa a chave anon/public e o Bearer token do usuário; não usa service role para leitura analítica.
- Parâmetros obrigatórios: `from`, `to` (ISO-8601 com timezone).
- Filtros opcionais: `source`, `channel`, `sentiment`, `category`.
- Intervalo: início inclusivo, fim exclusivo, máximo de 366 dias; sentimento aceita somente positive, neutral ou negative.

### 15.2 RPC e resposta

- Função: `public.reports_analytics(text, timestamptz, timestamptz, text, text, text, text)`.
- Fonte: somente linhas reais de `public.feedback`; não usa `integration_sync_runs`.
- Segurança: `SECURITY INVOKER`, valida `auth.uid()` e membership, restringe `organization_id` e preserva RLS da tabela.
- Retorna período/filtros aplicados, volume total, tendência diária por sentimento, distribuição de sentimento (contagem e percentual), distribuição por canal, distribuição de urgência e contagens high+critical/critical.
- Dias sem registros são preenchidos com zero; percentuais sem denominador são null.
- NPS e resolução retornam marcadores explícitos de bloqueio; não são calculados.

### 15.3 Testes adicionados

`tests/api/reports.test.ts` cobre sessão obrigatória, membership, tenant A/B, não invocação do RPC em acesso cruzado, uso do token do usuário, filtros independentes, datas inválidas/invertidas/acima de 366 dias, sentimento inválido, estado vazio e mapeamento de erro de autorização sem vazar detalhes SQL.

Esses testes são testes de endpoint com RPC mockada. Eles não substituem execução da função SQL real nem teste de RLS contra o banco.

### 15.4 Pendências de validação

- A migration `20261112223500_reports_analytics_rpc.sql` está versionada, mas não foi aplicada a nenhum banco.
- A migration deve ser revisada e aplicada primeiro no ambiente de teste dedicado, após autorização operacional específica; não aplicar em produção nesta etapa.
- Executar CI para o mesmo SHA, incluindo lint, typechecks e `npm run test:api`.
- Executar teste de integração contra RPC/RLS real com dois usuários e duas organizações no Supabase de teste.
- Verificar deployment Preview e testar `GET /api/reports` com sessão válida.
- O frontend demonstrativo e as exportações simuladas permanecem fora desta etapa de backend; não considerar exportação implementada.
