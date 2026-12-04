# ClarithmIA Connect — visão, arquitetura e plano de implementação

**Status:** proposta arquitetural documentada; implementação ainda não iniciada.  
**Branch de documentação:** `test/vercel-multitenant`  
**Regra de segurança do projeto:** não alterar `main`; desenvolver e validar na branch de teste.  
**Objetivo:** transformar Sources em uma central de conexões simples, segura e multitenant, reduzindo ao mínimo a necessidade de o cliente criar/copiar API Keys, Client IDs ou tokens.

## 1. Resumo executivo

Criar o módulo **ClarithmIA Connect**, uma camada comum de onboarding, autorização, armazenamento de credenciais, gestão de conexões e estado de sincronização para provedores externos.

A experiência principal deve seguir o padrão popular de autorização: o cliente clica em **Conectar com Google / Meta / X / LinkedIn**, escolhe a conta ou organização quando o provedor oferece essa opção, revisa as permissões, autoriza e retorna ao ClarithmIA com a conexão pronta. Sempre que possível, usar popup ou redirect OAuth com retorno automático. Não prometer popup universal: alguns provedores exigem redirect, revisão do app, permissões especiais ou etapas no portal do provedor.

A ClarithmIA administra as credenciais de aplicação (client ID/secret e chaves de servidor) uma vez por provedor/ambiente. O cliente concede autorização à sua própria conta. O modelo BYOK (Bring Your Own Key) fica como opção avançada para casos justificados, não como fluxo padrão.

## 2. Evidências observadas no código da branch

A leitura de `src/components/IntegrationModals.tsx`, `src/i18n/pt.ts`, `server/lib/integrations.ts`, `server/functions/integrations.ts` e `server/lib/auth.ts` indica:

- A interface atual usa um seletor de fontes e um modal de configuração baseado em campos manuais por provedor.
- O esquema atual do YouTube pede `channelId` e `apiKey`; X pede `accountId` e `bearerToken`; Instagram pede `accountId` e `accessToken`; Facebook pede `pageId` e `accessToken`; LinkedIn pede `organizationId` e `accessToken`; TikTok pede `clientKey` e `clientSecret`.
- O modal implementa fluxos especiais para webhook e X, e um teste de conexão para Zendesk. Os demais provedores caem no aviso de que dependem de aplicativo aprovado e credenciais OAuth/servidor.
- O backend já possui tipos de provedores, operações de integração, gestão de segredos, criptografia contextual e armazenamento associado a `organization_id`.
- `requireSourcesAuth` valida a sessão Supabase e resolve a organização por `organization_members`, sem confiar em organização/role fornecidos pelo browser.
- `server/lib/integrations.ts` lê e grava integrações e segredos em escopo de organização; segredos são descriptografados com contexto de organização, integração e tipo.
- A base atual é, portanto, um bom ponto de partida para a gestão multitenant de conexões. Não foi identificada, nos arquivos examinados, uma implementação OAuth genérica de ponta a ponta para os provedores sociais.

Esta seção registra somente o que foi observado nos arquivos examinados; a auditoria de rotas, migrations, políticas RLS, testes e deploy ainda deverá ser concluída antes de implementar.

## 3. Experiência de produto desejada

### Fluxo padrão do cliente

1. Abrir **Sources / Integrações**.
2. Encontrar o provedor e clicar em **Conectar**.
3. Ver uma explicação curta e específica dos dados/permissões solicitados.
4. Ser encaminhado ao provedor ou receber um popup seguro.
5. Escolher a conta, página, canal ou organização, se o provedor oferecer essa seleção.
6. Conceder as permissões.
7. Retornar ao ClarithmIA.
8. Ver o estado **Conectado**, a identidade da conta conectada, permissões concedidas, última sincronização e ações para sincronizar, reconectar ou desconectar.

### Estados de interface

- Disponível para conectar.
- Aguardando autorização.
- Autorização concluída / selecionando ativo (quando necessário).
- Conectado.
- Sincronizando.
- Atenção necessária / token expirado ou revogado.
- Erro recuperável / limite de API.
- Desconectado.

A interface deve distinguir “conta autorizada” de “dados sincronizados”; não declarar sucesso de ingestão apenas porque OAuth terminou.

### BYOK e fluxo manual

Manter uma opção avançada, escondida atrás de “Configuração avançada”, somente para provedores ou clientes que realmente precisem fornecer credenciais próprias. Nunca pedir ao usuário que cole um Client Secret da aplicação ClarithmIA. Não colocar segredos no frontend, localStorage, logs, analytics ou respostas da API.

## 4. Arquitetura proposta

### Frontend

- Evoluir `Sources` e `IntegrationModals` para um catálogo de provedores dirigido por metadados: método de conexão, capacidades, permissões, estado, requisitos e instruções.
- Separar o seletor visual, o fluxo de autorização e o cartão de estado da integração.
- Criar um cliente de fluxo OAuth que inicia a autorização no backend e trata callback/popup com validação de `state` e correlação de sessão.
- Exibir claramente conta/ativo conectado, escopos concedidos, sincronização, falhas e ações de gestão.
- Preservar acessibilidade, responsividade e traduções PT/EN.
- Não expor client secrets, refresh tokens ou API keys privadas no bundle do frontend.

### Backend

Criar uma camada comum de OAuth/connection orchestration, sem misturar a lógica específica de coleta de cada conector:

- `GET/POST /api/integrations/:provider/oauth/start` (ou endpoints equivalentes no padrão atual): autenticar o membro e criar uma tentativa de conexão.
- `GET /api/integrations/oauth/callback/:provider`: validar state, nonce/PKCE quando aplicável, trocar o authorization code no servidor e persistir os tokens.
- Endpoint de status/seleção de ativos quando o provedor exige escolher canal, página ou organização depois da autorização.
- Endpoints para refresh, reconexão, revogação e desconexão.
- Adaptadores por provedor para URLs, scopes, token exchange, refresh, user/account discovery, revocation e erros.
- Registrar auditoria de início, sucesso, falha, mudança de escopos, refresh, revogação e desconexão sem registrar tokens ou códigos secretos.
- Validar callback e origens permitidas; usar state imprevisível, TTL curto, uso único, proteção CSRF, PKCE quando suportado, redirect URI allowlist e rate limiting.
- Fazer troca de código e refresh exclusivamente no servidor.
- Persistir tokens com criptografia já existente e contexto tenant + integration + secret type; avaliar envelope encryption/KMS e rotação de chaves para produção.
- Separar credenciais globais da aplicação (por ambiente/provedor) dos tokens individuais dos clientes.
- Implementar jobs de sincronização independentes do fluxo OAuth; refresh de token não deve depender de o usuário manter a página aberta.

### Persistência / Supabase

Auditar e, se necessário, evoluir o modelo de dados para registrar:

- tentativa OAuth pendente com provider, organization_id, user_id, state hash, PKCE verifier criptografado quando necessário, redirect URI, expiração e status;
- identidade externa da conta/ativo, nome e metadados não secretos;
- escopos concedidos e versão de consentimento;
- access token, refresh token, token expiry e token type em armazenamento secreto criptografado;
- status da conexão, último refresh, último sync, erro normalizado e timestamps;
- histórico de eventos/auditoria.

Requisitos obrigatórios:
- RLS e constraints tenant-scoped; todas as consultas e mutações verificam `organization_id`.
- Nunca confiar em `organization_id` enviado pelo navegador; resolver a organização a partir da sessão e membership.
- Garantir que callback OAuth retome exatamente a organização e o usuário que iniciaram o fluxo, usando estado servidor-side de uso único.
- Impedir que o mesmo callback/state seja reutilizado ou associado a outro tenant.
- Revogar e apagar tokens de forma segura ao desconectar, preservando dados históricos de feedback quando a política do produto exigir.
- Definir política de retenção e remoção de dados de acordo com termos dos provedores.

## 5. Padrão de autorização: Google-like e compatibilidade com outros provedores

Sim, devemos adicionar a experiência “Continuar com Google / Conectar conta”, mas como padrão visual e de produto, não como uma única implementação técnica compartilhada por todos.

- **Google / YouTube:** OAuth 2.0 para dados vinculados à conta e recursos privados; API key gerenciada pela ClarithmIA pode servir consultas públicas dentro das quotas e políticas. O canal/conta pode precisar ser descoberto depois da autorização. Alguns escopos exigem verificação do app e política de dados.
- **Meta / Instagram / Facebook:** OAuth é possível, mas permissões, tipo de conta (ex.: profissional), Página vinculada, revisão do app e acesso avançado variam por produto. Pode haver etapa posterior para escolher Página/conta Instagram.
- **X:** OAuth 2.0 (e, conforme o endpoint/capacidade, outros métodos) é possível; acesso, escopos e limites dependem do plano e das políticas comerciais da API.
- **LinkedIn:** OAuth 2.0 é o padrão de autorização; acesso a dados organizacionais e APIs de comunidade pode depender de aprovação e permissões específicas.
- **TikTok:** OAuth existe, mas produto, escopos e revisão do app determinam quais dados podem ser acessados.
- **Zendesk / outros SaaS B2B:** em geral OAuth quando suportado; alguns clientes podem usar token de API ou credenciais específicas do workspace.
- **App Store Connect:** não presumir o mesmo login OAuth. Integrações de servidor frequentemente usam chave privada/API key e JWT vinculados ao emissor/equipe; pode exigir fluxo administrativo próprio.
- **Google Play Console:** frequentemente requer service account e permissões concedidas no Play Console; não é necessariamente o mesmo fluxo de consentimento de usuário do Google Sign-In.
- **Webhook:** não é OAuth; o onboarding deve gerar endpoint/segredo e fornecer instruções de configuração.

Conclusão: construir um **framework comum de conexões** com adaptadores por provedor e métodos de autenticação diferentes. Isso permite uma UX consistente sem fingir que todas as APIs oferecem o mesmo tipo de consentimento.

## 6. Alterações prováveis por área

### Frontend — esforço estimado

- Catálogo e cards de integração, filtros, estados e UX: **médio**.
- Fluxo de popup/redirect, callback, mensagens e recuperação: **médio a alto**.
- Substituir formulários manuais por botões OAuth por provedor: **médio**, desde que o backend esteja pronto.
- Tela de seleção de páginas/canais/organizações após OAuth: **médio**, varia por provedor.
- BYOK avançado e validação específica: **baixo a médio**.
- Traduções, acessibilidade e testes responsivos: **baixo a médio**.

### Backend — esforço estimado

- Orquestrador OAuth comum, state, PKCE, callback e troca de código: **alto**.
- Adaptador Google/YouTube completo: **médio a alto**.
- Adaptadores Meta, X, LinkedIn e TikTok: **alto**, principalmente por permissões, revisão, limites e diferenças de API.
- Refresh/revogação e ciclo de vida de tokens: **médio a alto**.
- Jobs de sincronização e tratamento de rate limits: **médio a alto**.
- Isolamento multitenant, auditoria, testes negativos e hardening de segurança: **alto e obrigatório**.
- App Store Connect / Play Console / integrações por chave de serviço: **médio a alto**, pois não seguem necessariamente OAuth de usuário.

### Banco / infraestrutura

- Reutilizar a tabela e RPCs existentes quando adequadas; não criar tabelas duplicadas sem auditoria.
- Migrations para tentativas OAuth, escopos, metadados de conta e auditoria, se não existirem.
- Segredos de aplicação no ambiente Vercel server-side, separados por Preview e Production.
- Segredos individuais dos clientes no cofre criptografado já existente ou solução equivalente.
- Cron/queue para refresh e sincronização.
- Configurar domínios/callbacks de cada ambiente e cadastro/verificação dos apps nos portais dos provedores.

## 7. O que tende a ser fácil, difícil e arriscado

**Mais fácil**
- Modernizar o catálogo e os cartões de Sources.
- Criar estados padronizados e UX de conexão.
- Reutilizar autenticação Supabase e a camada atual de armazenamento criptografado.
- Adicionar o fluxo OAuth para um primeiro provedor quando as credenciais de aplicação e os endpoints estiverem aprovados.

**Complexidade intermediária**
- Callback seguro, refresh de tokens, reconexão, seleção de ativos e mapeamento de escopos.
- Migrar gradualmente os formulários manuais para OAuth sem interromper conexões existentes.
- Normalizar erros e quotas diferentes por provedor.

**Mais difícil**
- Aprovação/verificação dos apps e permissões avançadas de cada plataforma.
- Acesso a dados restritos, páginas/organizações, métricas históricas e limites de API.
- Isolamento rigoroso entre tenants em callbacks, refresh workers e sincronizações assíncronas.
- Testes reais com contas de teste, contas profissionais, organizações e ambientes Preview/Production.
- Cumprimento de políticas de armazenamento, uso, exclusão e retenção de dados dos provedores.

**Risco central:** um OAuth bem-sucedido não garante acesso a todos os dados que o produto deseja analisar. O escopo, tipo de conta, aprovação do app, plano comercial e limites do provedor podem restringir a coleta.

## 8. Plano de execução sugerido

1. **Auditoria (sem alterar comportamento):** mapear a aba Sources, endpoints, funções, migrations, tabelas, RPCs, RLS, criptografia, env vars, testes e conectores atuais na branch de teste.
2. **Contrato de conexão:** definir estados, modelo de dados, API interna, eventos e interfaces dos adaptadores.
3. **Fundação OAuth:** state de uso único, callback, PKCE, token exchange, armazenamento e auditoria.
4. **Piloto Google/YouTube:** começar com leitura pública e OAuth para dados vinculados à conta, separando claramente API key de token OAuth.
5. **Migração de Sources:** habilitar OAuth para o piloto sem remover os caminhos manuais existentes até validar paridade.
6. **Outros provedores:** Meta, X, LinkedIn e TikTok um por vez, após verificar APIs, permissões e aprovação.
7. **Integrações não OAuth:** fluxos próprios para App Store Connect, Play Console, Zendesk por token e Webhook.
8. **Validação:** testes unitários, integração, segurança, tenant A/B, callback adulterado/reutilizado, token expirado/revogado, quotas, Preview e CI.
9. **Rollout:** feature flags por provedor/ambiente e migração progressiva; preservar rollback.

## 9. Critérios de aceite

- Cliente conecta o provedor suportado sem criar credenciais técnicas próprias.
- Client secrets e tokens nunca são enviados ao frontend nem aparecem em logs.
- Callback não pode ser falsificado, reutilizado ou transferido entre tenants.
- Refresh e sincronização funcionam sem a sessão do navegador aberta.
- A UI diferencia autorização, conexão e sincronização real.
- Desconectar revoga quando suportado e remove os segredos locais.
- Conexões legadas continuam funcionando durante a migração.
- Testes comprovam que tenant A não lê, atualiza, revoga ou sincroniza credenciais do tenant B.
- CI executa e reporta explicitamente os testes relevantes; não inferir cobertura por existência de scripts.

## 10. Prompt-resumo reutilizável

“Faça a auditoria e implemente gradualmente o ClarithmIA Connect na branch test/vercel-multitenant, mantendo main intocada. Transforme Sources em uma central de integrações com UX de autorização simples no padrão ‘Conectar com Google’, mas com adaptadores específicos por provedor. A ClarithmIA deve gerenciar credenciais globais de aplicação e armazenar tokens dos clientes de forma criptografada e isolada por organization_id. Audite e reutilize a infraestrutura existente de integrations, auth, secrets, Supabase e conectores. Implemente state de uso único, PKCE quando suportado, callback seguro, refresh, revogação, auditoria, seleção de ativos e estados de sincronização. Comece por Google/YouTube como piloto; depois avalie Meta, X, LinkedIn e TikTok. Mantenha BYOK como opção avançada e crie fluxos específicos para provedores que não usam OAuth de usuário, como App Store Connect, Play Console e Webhooks. Antes de alterar código, inventarie rotas, migrations, RLS, env vars, testes e integrações; apresente riscos e plano por etapas. Não remova os fluxos legados até validar a substituição. Execute testes de isolamento tenant A/B, segurança OAuth, CI e Preview; documente cada mudança e não faça merge para main sem autorização.”

## 11. Decisões ainda abertas

- Quais provedores entram no primeiro lançamento além do piloto Google/YouTube.
- Quais scopes e tipos de dados serão necessários para cada provedor.
- Se o ClarithmIA Connect terá limites por plano, quotas compartilhadas ou BYOK em planos específicos.
- Se será necessário adotar KMS/cofre externo além da criptografia atual.
- Quais callbacks/domínios oficiais serão usados em Preview e Production.

---
**Nota de implementação:** este documento é uma especificação inicial baseada nos arquivos examinados. Não representa confirmação de que todos os provedores já estejam aprovados ou que todos os endpoints OAuth existam. A auditoria completa precede alterações funcionais.
