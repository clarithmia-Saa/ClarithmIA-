# Validador Local ClarithmIA

O validador substitui parte do diagnóstico que antes dependia do GitHub Actions, sem criar funções Vercel nem modificar workflows.

## Requisitos

- Node.js 22.x
- Dependências instaladas com `npm ci`
- Repositório clonado localmente

## Uso

- `npm run validate:local`: lint, typecheck frontend/API, testes API e limite de funções Vercel.
- `npm run validate:local:full`: auditoria de dependências, todos os typechecks e testes disponíveis, build, RLS no TEST e benchmarks de conhecimento em TEST/PRIMARY quando as credenciais estiverem presentes.
- Acrescente `--require-env` ao comando completo para transformar verificações opcionais sem credenciais em falhas explícitas.

O script não instala dependências automaticamente. Execute `npm ci` uma vez após clonar/atualizar o projeto.

## Secrets e credenciais

Os nomes esperados são derivados dos workflows atuais. O validador lê somente variáveis de ambiente do processo e nunca imprime valores.

- Secrets armazenados em GitHub Actions não são recuperáveis pelo script local nem ficam automaticamente disponíveis fora de um workflow.
- Não é necessário cadastrar novamente Secrets no GitHub ou Vercel.
- Para execução local, carregue credenciais no ambiente por um gerenciador de secrets ou arquivo local ignorado pelo Git. Nunca faça commit de `.env`, service-role keys, senhas ou tokens.
- O script informa quais nomes estão ausentes. Verifica a conectividade REST e aceitação da chave de service role nos dois projetos quando URL e chave estão disponíveis.
- RLS usa exclusivamente usuários/organizações de teste no projeto TEST. Nunca apontar esse conjunto de testes para PRIMARY.
- Os benchmarks existentes são executados em modo de leitura; os resultados são apresentados separadamente para TEST e PRIMARY.

## Limitações explícitas

A verificação REST confirma conectividade e aceitação da chave, mas não substitui testes SQL de schema, grants, policies ou advisors. Esses diagnósticos mais profundos continuam sendo executados separadamente por consultas read-only/conectores Supabase. O script não tenta ler valores de Secrets do GitHub, não altera bancos, não aplica migrations, não executa scheduler/ingestão e não faz deploy.

Vercel: o validador local confere o limite de funções e os typechecks. Testes HTTP de Preview exigem deployment URL exata, token de automação e credenciais de teste; não são disparados automaticamente para evitar chamadas inesperadas a deployments.
