# Integrações multiempresa

A fundação de integrações usa `organization_integrations`, `integration_secrets` e `integration_sync_runs`.

## Chave de criptografia

Antes de aceitar credenciais reais, configure `INTEGRATION_ENCRYPTION_KEY` somente no ambiente de funções Netlify (não usar prefixo `VITE_`, não colocar no repositório e não compartilhar com o browser).

Gere uma chave aleatória de 32 bytes e codifique em Base64, por exemplo localmente com:

```sh
openssl rand -base64 32
```

A aplicação usa AES-256-GCM com IV aleatório de 96 bits e envelope versionado `v1.<iv-base64>.<ciphertext-base64>`. A chave nunca é armazenada no banco. Planeje rotação por versão antes de trocar a chave. Perder a chave torna os tokens já armazenados irrecuperáveis.

## Segurança e ativação

- `integration_secrets` não tem policy nem grants para `anon`/ `authenticated`.
- O backend valida a sessão Supabase e resolve a organização por membership antes de consultar integrações.
- A API nunca devolve credenciais.
- Não ativar conexões reais até configurar a chave em ambiente seguro e completar os testes E2E.
- A migration deve ser aplicada separadamente, após revisão e autorização específica.
