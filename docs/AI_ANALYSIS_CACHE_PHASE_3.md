# ClarithmIA — Fase 3: Cache de análises de feedback

Branch de trabalho: `test/vercel-multitenant`

## Objetivo
Evitar chamadas repetidas ao provedor quando o mesmo feedback, no mesmo workspace, já foi analisado com o mesmo contrato, prompt e modelo. Reduzir latência e custo sem reaproveitar análises obsoletas, misturar tenants ou depender de cache em memória de instâncias serverless.

## Escopo e etapas
1. **Contrato de cache:** fingerprint SHA-256 calculado no servidor a partir da organização, conteúdo normalizado/redigido, metadados usados no prompt, versão do prompt/schema e modelo selecionado. Não armazenar texto bruto na chave.
2. **Reuso persistente por feedback:** guardar fingerprint e timestamp em `analysis_details.processingCache`, dentro da linha de feedback já existente. Reutilizar apenas quando fingerprint, modelo, versão de schema e idade estiverem válidos.
3. **Invalidação:** qualquer alteração em texto, assunto, nota, origem/canal/idioma, modelo, prompt ou schema muda o fingerprint; cache expirado ou incompleto é ignorado. TTL inicial conservador: 7 dias.
4. **Resposta consistente:** reconstruir a análise a partir dos campos persistidos; a API informa `cache.hit`, `cache.ttlSeconds` e mantém a telemetria original como histórico, sem executar o provedor nem gerar novos tokens em cache hit.
5. **Concorrência e falhas:** o cache só é marcado após o PATCH de análise retornar a linha persistida. O PATCH compara organização, ID e os campos de origem/canal/assunto/texto/nota/idioma lidos antes da chamada; se o feedback mudar durante a inferência, não sobrescreve a edição e retorna `FEEDBACK_CHANGED_DURING_ANALYSIS` (409). Cache hit não faz nova gravação. Uma falha de leitura/autorização não é convertida em cache miss silencioso.
6. **Segurança multi-tenant:** organização sempre derivada da autenticação no servidor; query de leitura/escrita sempre inclui `organization_id`; nunca cache compartilhado entre organizações; sem cache no browser, CDN ou memória global.
7. **Testes:** testes unitários de fingerprint estável/isolado e integração do handler para miss/hit, ausência de segunda chamada ao provedor, preservação da telemetria, invalidação por edição, expiração, reanálise forçada, filtros por organização e proteção contra sobrescrita após edição concorrente.
8. **Validação:** GitHub Actions como gate. Não adicionar funções serverless; integrar ao handler existente. Como o cache usará colunas já existentes, não criar migration se a auditoria confirmar que o contrato atual é suficiente. Se uma mudança de banco se tornar necessária, aplicar no TEST, validar e sincronizar a mesma alteração no Production imediatamente na mesma etapa, sem copiar fixtures ou dados sintéticos.

## Limitações e salvaguardas
- Esta primeira versão é cache persistente por registro de feedback; não é cache semântico global nem deduplicação entre registros diferentes.
- TTL de 7 dias é uma política inicial e poderá ser ajustada por retenção/privacidade.
- Reanálise manual forçada (`forceReanalysis: true`) ignora o cache.
- Duas requisições simultâneas que partem de um cache frio e do mesmo conteúdo ainda podem chamar o provedor em paralelo; a escrita condicional impede sobrescrita de conteúdo editado, mas esta versão não implementa single-flight distribuído por feedback.
- Não usar cache para respostas de chat, contexto agregado de workspace, sugestões do Inbox ou tarefas com contexto dinâmico.
- Não prometer economia percentual sem volume e telemetria real.
- Modelo alternativo/definitivo e benchmark comparativo permanecem adiados, conforme decisão de produto registrada na Fase 2.

## Resultado da implementação e validação
- Fingerprint SHA-256 tenant-scoped em `server/lib/ai-engine.ts`, usando os campos efetivamente enviados ao prompt, modelo, versão de schema e versão de prompt.
- Cache persistente no JSONB `feedback.analysis_details.processingCache`, TTL de 7 dias; sem migration ou nova tabela.
- `server/functions/ai.ts` reutiliza os campos analíticos persistidos, mantém detalhes e telemetria anteriores e devolve `cache.hit`.
- Reanálise forçada ignora o cache; conteúdo alterado invalida o fingerprint; gravação condicional evita substituir uma edição ocorrida durante a inferência.
- Testes de integração cobrem hit/miss, não repetir chamada ao modelo, persistência, telemetria, invalidação, TTL, forceReanalysis e alteração concorrente.
- GitHub Actions CI run `48882811755` aprovado: lint, typecheck frontend/server/testes, 357 testes API, 21 testes de política de senha, 29 testes de recuperação, integração RLS, build e benchmarks/paridade Knowledge TEST/PRIMARY. Nos testes de API: 357/357 aprovados, 0 falhas.
- O job separado de Preview/Vercel não é gate operacional, conforme decisão do projeto; a validação desta fase usa GitHub Actions.
- Nenhuma alteração de banco foi necessária, portanto TEST `gzxvyfhaxeyurdkqdvwm` e Production `tawvmtfqvcniaoqovpzq` não receberam migrations ou dados nesta fase. Os benchmarks de CI nos dois projetos foram aprovados.
- A rota foi integrada ao endpoint `api/index.ts` existente; `vercel.json` continua definindo uma única função serverless (`api/index.ts`), abaixo do limite de 12.

## Nota de segurança — `private_ai.provider_leases`
A inspeção da migration `20261204010000_fix_ai_provider_lease_service_role_auth.sql` confirma que o schema `private_ai` revoga privilégios de `public`, `anon` e `authenticated`, e a tabela também revoga esses privilégios; as funções `SECURITY DEFINER` só permitem `EXECUTE` a `service_role`. Portanto, RLS desabilitado nessa tabela privada não é, isoladamente, uma exposição: não ativar RLS sem desenhar políticas e testar o caminho do limiter. A advertência anterior de “crítico” foi excessiva e fica corrigida.

## Critério de conclusão
A Fase 3 está **concluída no escopo aprovado**. Cache persistente, invalidação, expiração, reanálise forçada, isolamento por organização, proteção contra edição concorrente, testes e CI foram validados. Limitação conhecida: cold misses simultâneos podem duplicar chamadas de IA; single-flight distribuído não faz parte desta versão. O limite de 12 funções serverless foi preservado.
