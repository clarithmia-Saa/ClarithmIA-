# ClarithmIA — Fase 3: Cache de análises de feedback

Branch de trabalho: `test/vercel-multitenant`

## Objetivo
Evitar chamadas repetidas ao provedor quando o mesmo feedback, no mesmo workspace, já foi analisado com o mesmo contrato, prompt e modelo. Reduzir latência e custo sem reaproveitar análises obsoletas, misturar tenants ou depender de cache em memória de instâncias serverless.

## Escopo e etapas
1. **Contrato de cache:** fingerprint SHA-256 calculado no servidor a partir da organização, conteúdo normalizado/redigido, metadados que influenciam a análise, versão do prompt/schema e modelo selecionado. Não armazenar texto bruto na chave.
2. **Reuso persistente por feedback:** guardar fingerprint e timestamp em `analysis_details.processingCache`, dentro da linha de feedback já existente. Reutilizar apenas quando fingerprint, modelo, versão de schema e idade estiverem válidos.
3. **Invalidação:** qualquer alteração em texto, assunto, nota, origem/canal/idioma, modelo, prompt ou schema muda o fingerprint; cache expirado ou incompleto é ignorado. TTL inicial conservador: 7 dias.
4. **Resposta consistente:** reconstruir a análise a partir dos campos persistidos; marcar explicitamente `cacheHit`, não contabilizar tokens antigos como consumo desta chamada e preservar a telemetria original armazenada.
5. **Concorrência e falhas:** não marcar cache antes de persistência concluída; falha de leitura do cache deve degradar para análise normal, sem falha silenciosa de autorização; escrita de metadados deve permanecer best-effort somente se a resposta analítica já foi persistida.
6. **Segurança multi-tenant:** organização sempre derivada da autenticação no servidor; query de leitura/escrita sempre inclui `organization_id`; nunca cache compartilhado entre organizações; sem cache no browser, CDN ou memória global.
7. **Testes:** hit, miss, expiração, mudança de texto, nota, idioma, modelo, prompt/schema, tenant isolation, payload legado sem metadados, falha do cache e concorrência.
8. **Validação:** GitHub Actions como gate. Não adicionar funções serverless; integrar ao handler existente. Como o cache usará colunas já existentes, não criar migration se a auditoria confirmar que o contrato atual é suficiente. Se uma mudança de banco se tornar necessária, aplicar no TEST, validar e sincronizar a mesma alteração no Production imediatamente na mesma etapa, sem copiar fixtures ou dados sintéticos.

## Limitações e salvaguardas
- Esta primeira versão é cache persistente por registro de feedback; não é cache semântico global nem deduplicação entre registros diferentes.
- TTL de 7 dias é uma política inicial e poderá ser ajustada por retenção/privacidade.
- Reanálise manual forçada deverá ignorar o cache (não introduzir bypass implícito).
- Não usar cache para respostas de chat, contexto agregado de workspace, sugestões do Inbox ou tarefas com contexto dinâmico.
- Não prometer economia percentual sem volume e telemetria real.
- Modelo alternativo/definitivo e benchmark comparativo permanecem adiados, conforme decisão de produto registrada na Fase 2.

## Critério de conclusão
Todos os cenários de validade/invalidação/isolamento passam nos testes; Actions geral aprovada; limite de 12 funções serverless preservado; sem cache de dados entre tenants; comportamento legado continua correto.
