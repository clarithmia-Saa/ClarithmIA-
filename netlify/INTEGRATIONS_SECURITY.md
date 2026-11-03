# Integrações multiempresa

A fundação de integrações usa `organization_integrations`, `integration_secrets` e `integration_sync_runs`. Todas as gravações de integrações e credenciais passam pela RPC `public.manage_organization_integration`, que executa criação, atualização de metadados/segredos e exclusão na mesma transação PostgreSQL. A RPC é executável somente por `service_role`; o backend valida a sessão Supabase e resolve a organização por membership antes de chamá-la.

## Chaves de criptografia

Configure as chaves somente no ambiente de funções Netlify (nunca usar prefixo `VITE_`, não colocar no repositório e não compartilhar com o browser).

- `INTEGRATION_ENCRYPTION_KEY_VERSION`: versão ativa para novas gravações (inteiro positivo; padrão `1`).
- `INTEGRATION_ENCRYPTION_KEY_V1`, `INTEGRATION_ENCRYPTION_KEY_V2` etc.: chaves Base64 de 32 bytes por versão.
- `INTEGRATION_ENCRYPTION_KEY`: compatibilidade legada para leitura/gravação v1; migre para `INTEGRATION_ENCRYPTION_KEY_V1`.

Gere cada chave aleatória de 32 bytes e codifique em Base64, por exemplo localmente com:

```sh
openssl rand -base64 32
```

A aplicação usa AES-256-GCM com IV aleatório de 96 bits e envelope `vN.<iv-base64>.<ciphertext-base64>`. A versão é persistida em `integration_secrets.key_version`. A rotina criptográfica permite descriptografar versões antigas enquanto a chave correspondente estiver configurada e recriptografar com a versão ativa. Não remova uma chave antiga enquanto existirem registros que dependam dela.

## Permissões e ativação

- `integration_secrets` não tem policy nem grants para `anon`/`authenticated`.
- A API exige sessão Supabase e membership válido para a organização solicitada.
- Somente `admin` e `editor` podem criar, atualizar ou excluir integrações; `viewer` e papéis desconhecidos não podem gravar.
- A API nunca devolve credenciais nem ciphertext.
- Não ativar conexões reais até configurar as chaves em ambiente seguro, aplicar a migration com autorização específica e completar testes E2E cross-organization.
- A migration não deve ser aplicada automaticamente pelo deploy; sua aplicação requer revisão e autorização separada.
