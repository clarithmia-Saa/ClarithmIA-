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
