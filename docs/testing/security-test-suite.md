# ClarithmIA — segurança e testes permanentes

## Camadas de validação

1. **Unitários/API simulados:** executados por `test:api`, `test:password` e `test:recovery`. Verificam regras de aplicação, respostas e falhas simuladas; não provam isolamento real do PostgreSQL.
2. **Integração Supabase (read-only):** `test:security:integration` usa dois usuários autenticados e duas organizações distintas para verificar visibilidade de organizações e memberships sob RLS.
3. **Homologação manual:** fluxos de escrita, RBAC e provisionamento devem ser verificados no projeto Supabase exclusivo de teste, com identidades e registros descartáveis.

## Executar a suíte RLS real

Configure no ambiente local, somente com dados do projeto Supabase de teste:

- `SUPABASE_TEST_URL`: URL HTTPS do projeto de teste.
- `SUPABASE_TEST_ANON_KEY`: chave publishable/anon do projeto de teste.
- `SUPABASE_TEST_USER_A_TOKEN` e `SUPABASE_TEST_USER_B_TOKEN`: access tokens de dois usuários de teste já autenticados.
- `SUPABASE_TEST_ORG_A_ID` e `SUPABASE_TEST_ORG_B_ID`: IDs das organizações distintas, cada usuário pertencendo somente à sua organização.

Nunca use URL, chaves ou tokens de produção. Nunca use `service_role` nesses testes. Não grave tokens em arquivos versionados, logs, issues ou relatórios.

Com as variáveis configuradas:

```bash
npm run typecheck:tests
npm run test:security:integration
```

Sem todas as variáveis, os testes de integração ficam **skipped** (não aprovados). A CI comum executa esse comando sem segredos e, portanto, valida a descoberta/estrutura do teste sem acessar banco algum.

## Limites e interpretação

- A suíte automatizada atual de integração faz somente SELECT e não cria, atualiza ou exclui dados.
- Um teste skipped ou sem ambiente disponível é **inconclusivo**, nunca aprovado.
- A suíte ainda não prova UPDATE/DELETE/INSERT cruzado, papéis viewer/editor/admin, JWT expirado/forjado, nem provisionamento por RPC em sessão real. Esses casos exigem etapa posterior com fixtures descartáveis e políticas de limpeza cuidadosamente limitadas ao projeto de teste.
- Não executar migrações, SQL destrutivo, testes de carga ou operações administrativas no CI comum.
- Não apontar os testes para produção, nem mesmo para consultas.

## Modelo de relatório por rodada

- Data/hora e commit:
- Branch e ambiente:
- Comandos executados:
- Unitários/API: aprovado / reprovado / inconclusivo:
- Integração Supabase: aprovado / reprovado / skipped / inconclusivo:
- Evidências (IDs de execução e trechos sem dados sensíveis):
- Falhas e gravidade:
- Riscos e pendências:
- Resultado geral: aprovado / reprovado / inconclusivo:

## Etapas planejadas

1. Inventário e organização.
2. Autenticação e API.
3. Isolamento multi-tenant e RBAC.
4. Integração real no Supabase de teste.
5. CI e documentação.
6. Relatório final e plano de manutenção.

A aprovação de uma etapa não implica aprovação das seguintes.

## Credenciais internas por organização

Para chamadas server-to-server às rotas de fontes, use `INTERNAL_ORGANIZATION_KEYS` como JSON object no ambiente backend da Vercel:

```json
{
  "<organization-uuid>": "<segredo aleatório exclusivo com pelo menos 32 caracteres>"
}
```

Cada segredo autentica somente a organização associada à sua chave. Se o cliente enviar `x-organization-id`, o valor deve coincidir com a organização da credencial; o cabeçalho não concede acesso a outro tenant. Segredos repetidos entre organizações, UUIDs inválidos, JSON malformado ou segredos menores que 32 caracteres fazem a configuração falhar fechada.

As variáveis legadas `INTERNAL_API_KEY` / `INTERNAL_API_KEYS` permanecem temporariamente compatíveis, mas são limitadas a `DEFAULT_ORGANIZATION_ID` e não podem selecionar outro tenant. Rotacione os consumidores para as credenciais por organização e remova as variáveis legadas após a migração. Nunca coloque essas chaves em variáveis `VITE_*`, código cliente ou repositório.

O endpoint interno do conector Twitter legado continua usando a chave global restrita ao tenant padrão; a nova configuração por organização não altera esse fluxo.

## Testes HTTP autenticados no Preview

A suíte `test:security:http` chama o deployment Vercel Preview real usando dois access tokens independentes do Supabase secundário. Ela valida ausência/token inválido (401), leitura de sources e integrations no tenant próprio (200), seleção do tenant alheio via `x-organization-id` (403) e pertencimento dos sources retornados.

Configure como **GitHub Actions Repository Secrets** (Settings → Secrets and variables → Actions → Repository secrets):

- `VERCEL_HTTP_TEST_URL`: origin HTTPS do deployment Preview;
- `SUPABASE_TEST_URL`: URL do projeto secundário `gzxvyfhaxeyurdkqdvwm`;
- `SUPABASE_TEST_ANON_KEY`: chave pública do projeto secundário;
- `SUPABASE_TEST_USER_A_EMAIL`, `SUPABASE_TEST_USER_A_PASSWORD`, `SUPABASE_TEST_USER_B_EMAIL`, `SUPABASE_TEST_USER_B_PASSWORD`: credenciais de dois usuários descartáveis distintos; os access tokens são obtidos no início de cada execução e nunca armazenados como secrets de longa duração;
- `SUPABASE_TEST_ORG_A_ID`, `SUPABASE_TEST_ORG_B_ID`: organizações distintas, cada uma pertencente ao respectivo usuário.

**Repository Secrets são suficientes para o workflow atual.** Não é necessário duplicar os valores em Environment Secrets, pois o job não declara um `environment:`. Secrets cadastrados em um Environment não são disponibilizados automaticamente a esse job.

A suíte rejeita qualquer Supabase diferente do projeto secundário esperado e qualquer host que não seja `vercel.app`. Não usa service role, não cria nem modifica registros e não imprime tokens. A CI ignora o teste com aviso quando os secrets não estão configurados; isso é **skipped/inconclusivo**, não aprovação.

Execução local:

```bash
npm run test:security:http
```

## Verificação após cadastrar os GitHub Actions Secrets

Após cadastrar os nove Repository Secrets acima, um novo evento `push` na branch de migração executa a etapa HTTP autenticada. Confirme no log da etapa `Run authenticated multi-tenant Preview HTTP tests` que os testes foram realmente executados; a mensagem de `skipped` indica secrets ausentes ou incompletos e não deve ser tratada como aprovação. A execução deve terminar com sucesso e apresentar os casos autenticados aprovados para que a validação HTTP seja considerada concluída.
