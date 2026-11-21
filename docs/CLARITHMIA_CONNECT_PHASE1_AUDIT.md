# ClarithmIA Connect — Fase 1: auditoria técnica

**Data da auditoria:** 2026-11-16  
**Branch examinada:** `test/vercel-multitenant`  
**Escopo:** somente leitura; nenhuma alteração funcional, migration ou configuração foi aplicada.  
**Main:** não alterada.

## 1. Decisão de produto aprovada

A identidade e a estrutura abaixo foram aprovadas:

- Nome visível da aba: **Integrations** (PT: Integrações).
- Nome da infraestrutura compartilhada: **ClarithmIA Connect**.
- Áreas de produto: **Connected**, **Discover**, **Activity** e **Settings**.
- Ação principal: **Connect**.
- A conexão deve separar autorização da conta e sincronização de dados.
- A experiência deve seguir o padrão de consentimento do Google quando o provedor suportar, sem presumir que todos os provedores usam OAuth ou popup.

## 2. Resumo executivo da auditoria

A ClarithmIA já possui uma fundação útil de integrações: cadastro por organização, armazenamento separado de segredos criptografados, histórico de sincronização e endpoints de Sources/Integrations. Entretanto, o produto ainda expõe uma UX baseada em formulários manuais e não foi encontrada implementação de OAuth social ponta a ponta.

**Conclusão:** não reconstruir tudo. Evoluir a camada atual e introduzir um orquestrador OAuth + adaptadores de provedor. A tabela `organization_integrations` deve ser a candidata principal para identidade e ciclo de vida das conexões; `sources` deve ser tratada como legado/compatibilidade ou projeção operacional enquanto consumidores antigos forem migrados.

## 3. Frontend encontrado

Arquivos examinados:

- `src/App.tsx`: importa `SourcesView`, mantém o destino interno `sources`, título via tradução `dataSources` e renderiza a página.
- `src/components/AppNav.tsx`: destino `sources` e ícone `database` ainda fazem parte da navegação.
- `src/components/SourcesView.tsx`: lista fontes, consulta `GET /api/sources`, conecta por modal, desconecta por `PATCH /api/sources`, apresenta contagem e último sync.
- `src/components/IntegrationModals.tsx`: seletor e formulários por plataforma.
- `src/components/platforms.tsx`: enumeração e ícones das plataformas.
- `src/i18n/en.ts` e `src/i18n/pt.ts`: textos de Sources/Data sources e textos de formulários.

### Achados de UX

1. O fluxo padrão solicita credenciais manuais. YouTube pede `channelId` + `apiKey`; Instagram `accountId` + `accessToken`; Facebook `pageId` + `accessToken`; LinkedIn `organizationId` + `accessToken`; TikTok `clientKey` + `clientSecret`.
2. O modal contém caminhos específicos para X, Zendesk e Webhook; os outros provedores retornam aviso de dependência de credenciais de desenvolvedor.
3. A UI representa no máximo uma entrada por plataforma: usa `Set<PlatformId>`, encontra fontes por `platform` e usa `platform-index` como chave. Isso não atende bem organizações que queiram conectar várias contas/canais/páginas do mesmo provedor.
4. A página mistura catálogo, estado da conexão, contagem de feedback e último sync. A nova UX deve separar estado de autorização e estado de sincronização.
5. Traduções e navegação estão fortemente acopladas ao termo Sources/Data sources; a troca visual para Integrations precisa atualizar menus, onboarding, assistente, dashboard, relatórios e textos de ajuda, mas não necessariamente renomear IDs internos/URLs no primeiro passo.

## 4. Backend e rotas encontrados

Arquivos/rotas examinados:

- `api/sources.ts` → `server/functions/sources.ts`.
- `api/integrations.ts` → `server/functions/integrations.ts`.
- `api/integrations/rotate-secrets.ts` e `server/functions/rotate-integration-secrets.ts`.
- `server/functions/connectors-x.ts`.
- `server/functions/connectors-zendesk.ts`.
- `server/functions/webhooks-incoming.ts`.
- `server/lib/integrations.ts`, `server/lib/integration-crypto.ts` e `server/lib/auth.ts`.

### Achados

1. `/api/integrations` implementa CRUD de conexões, lista e histórico de execuções; o segredo é criptografado no servidor antes de persistir.
2. A allowlist atual de segredos já reconhece `access_token`, `refresh_token` e `client_secret`, mas isso não constitui implementação de OAuth.
3. O banco é acessado por service role no backend e as operações de escrita passam pela RPC `manage_organization_integration`.
4. A autenticação de Sources resolve a organização por sessão Supabase + `organization_members`; não confia no organization_id/role do browser. O endpoint de gerenciamento de integrações exige sessão Supabase e papel admin/editor para mutações.
5. O conector X usa bearer token armazenado na integração; Zendesk possui caminho para bearer ou API token.
6. Não foram encontrados handlers OAuth start/callback, rotas de consentimento, troca de authorization code, refresh automático ou revogação OAuth nos diretórios `api/integrations` e `server/functions` examinados.
7. Não foi encontrado conector YouTube em `server/functions` no diretório examinado; o YouTube aparece no catálogo/formulário, mas requer auditoria/implementação própria de coleta.
8. Os adaptadores sociais restantes (Instagram, Facebook, TikTok, LinkedIn) não aparecem como conectores de backend equivalentes ao X/Zendesk na listagem examinada.

### Risco importante: desconexão incompleta do X

Em `SourcesView.tsx`, o fluxo `disconnect(platform)` chama `DELETE /api/integrations?id=...` somente para Webhook. Para X, a UI atualiza `sources` via `PATCH /api/sources`, mas não remove a integração X nem seus segredos por esse caminho.

Isso pode deixar a credencial X persistida mesmo quando a interface indica desconexão. O conector X ainda procura a integração e o bearer token pelo integrationId. **Prioridade alta para corrigir antes do rollout da nova central.** Na arquitetura nova, desconectar deve revogar no provedor quando possível, remover/invalidar tokens e atualizar o estado da conexão numa operação consistente.

## 5. Modelo de dados e Supabase

Projetos encontrados na conta:

- `ClarithmIA-SaaS`: ref `gzxvyfhaxeyurdkqdvwm`? **Não** — a listagem identifica este ref como `gzxvyfhaxeyurdkqdvwm` e o teste HTTP multitenant fixa esse ref como o projeto secundário dedicado; nome listado: `ClarithmIA-SaaS`.
- `clarithmia@gmail.com's Project`: ref `tawvmtfqvcniaoqovpzq`.

**Atenção:** o código do teste HTTP confirma que `gzxvyfhaxeyurdkqdvwm` é o Supabase secundário dedicado para testes. O mapeamento operacional do outro projeto para “principal” precisa ser confirmado com as variáveis de ambiente da Vercel antes de qualquer migration. Não inferir produção somente pelo nome do projeto.

Os dois projetos retornaram a mesma lista de 14 migrations, terminando em `20261112223500_reports_analytics_rpc`, e as mesmas tabelas/colunas examinadas:

- `sources`
- `organization_integrations`
- `integration_secrets`
- `integration_sync_runs`
- `organizations`
- `organization_members`
- `feedback`

Ambos retornaram zero linhas em `sources`, `organization_integrations`, `integration_secrets` e `integration_sync_runs`; portanto, não há conexões persistidas nessas tabelas no momento da consulta. Os projetos diferem na contagem observada de organizações/membros: um retornou 4 organizações/2 membros e o outro 2 organizações/1 membro. Não foi feita leitura de dados pessoais.

### Segurança/RLS observada

- RLS está habilitado nas tabelas examinadas.
- `sources` tem políticas tenant-scoped para SELECT/INSERT/UPDATE/DELETE usando helpers do schema privado.
- `organization_integrations` e `integration_sync_runs` permitem SELECT a membros da organização.
- `integration_secrets` não tem policy para authenticated e revoga explicitamente todos os privilégios de anon/authenticated; service_role mantém acesso. O advisor INFO “RLS enabled no policy” é esperado nesse desenho de acesso restrito ao backend, mas deve permanecer documentado e validado.
- A RPC `manage_organization_integration` é SECURITY DEFINER, tem search_path vazio e EXECUTE restrito a service_role — adequado ao padrão atual de escrita server-side.
- A função `public.provision_organization` é SECURITY DEFINER e está executável por authenticated; o Supabase Advisor emitiu WARN. O corpo consultado exige `auth.uid()`, valida os argumentos, serializa provisionamento por advisory lock e verifica membership. Não é falha confirmada, mas requer revisão de privilégios/ameaças antes de reutilizar como padrão.

### Supabase Advisors (16/11/2026)

Os dois projetos retornaram findings equivalentes:

- **Security:** INFO para `integration_secrets` sem policy (compatível com a intenção de negar acesso direto ao cliente); WARN para `public.provision_organization` SECURITY DEFINER acessível a authenticated; WARN para proteção contra senhas vazadas desabilitada.
- **Performance:** índices sem uso, inclusive índices de `sources`, `integration_secrets` e `integration_sync_runs`. Não remover durante a fase de desenho: a baixa utilização pode refletir tabelas ainda vazias.
- **Health:** sem findings retornados.

Referências dos advisors:
- https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy
- https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable
- https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection

## 6. Testes e lacunas

Encontrados testes existentes:

- `tests/api/sources.test.ts`
- `tests/api/integrations.test.ts`
- `tests/api/integration-crypto.test.ts`
- `tests/api/webhook-tenant.test.ts`
- `tests/security/http-multitenant.integration.test.ts`

O teste HTTP multitenant exige Preview Vercel e duas contas/organizações no Supabase secundário, e contém uma proteção explícita para apontar ao projeto secundário. Isso é uma base útil.

Não foi possível executar os scripts de teste/CI nesta auditoria somente via leitura de arquivos e consultas read-only. A existência de testes não prova que passaram nem que o Preview executou todos eles. Não há testes OAuth porque não foi encontrada a implementação OAuth correspondente.

## 7. Problemas priorizados

| Prioridade | Achado | Ação necessária |
|---|---|---|
| P0 | Desconexão X não apaga/rotaciona a integração e o token | Criar operação consistente de desconexão/revogação e teste de regressão |
| P1 | Ausência de OAuth start/callback/PKCE/state | Projetar e implementar orquestrador seguro |
| P1 | Não há conector YouTube identificado no backend | Implementar API Data + OAuth conforme dados públicos/privados |
| P1 | UI suporta apenas uma conexão por plataforma | Migrar modelo de UI para integrationId/conta/ativo |
| P1 | `sources` e `organization_integrations` têm estados/modelos diferentes | Definir fonte de verdade e estratégia de compatibilidade |
| P1 | Sem status independente de autorização e sincronização na UI | Separar lifecycle de conexão e sync |
| P2 | Vocabulário Sources/Data sources disperso em navegação, traduções e assistente | Atualizar para Integrations por etapas, mantendo IDs/rotas internas até migração |
| P2 | WARN de `provision_organization` e leaked-password protection | Revisão de segurança e decisão documentada |
| P2 | Índices não usados em tabelas vazias | Reavaliar após dados e workload reais, sem remoção prematura |

## 8. Arquitetura recomendada após auditoria

1. `Integrations` é a experiência de produto.
2. `ClarithmIA Connect` é o serviço compartilhado de conexão e autorização.
3. `organization_integrations` é a fonte de verdade candidata para cada conexão/conta autorizada.
4. `integration_secrets` permanece inacessível diretamente ao cliente e guarda tokens criptografados.
5. `integration_sync_runs` guarda o histórico operacional.
6. `sources` deve permanecer temporariamente como compatibilidade/projeção para consumidores antigos (Dashboard/Reports/Inbox), e só ser aposentada após inventário e migração dos consumidores.
7. O modelo precisa suportar várias contas do mesmo provider dentro de uma organização; o vínculo deve ser por integrationId e identidade externa, não somente por provider.
8. Criar adaptadores específicos: OAuth quando suportado; chave de API/service account/webhook quando o provedor exigir.

## 9. Próximos passos da Fase 1

1. Confirmar o mapeamento de cada Supabase para Vercel Preview/Production e variáveis de ambiente sem revelar valores secretos.
2. Inventariar todos os consumidores de `sources` no Dashboard, Reports, Inbox, onboarding e assistente.
3. Inspecionar constraints/índices e políticas RLS de `sources` e `organization_integrations` em detalhe.
4. Auditar todos os fluxos de disconnect, update, delete, refresh e sync por provider.
5. Mapear variáveis de ambiente requeridas por provedor (somente nomes, nunca valores) e configuração de callbacks/domínios.
6. Obter resultados reais de CI/Preview para o HEAD atual e executar testes focados quando ambiente estiver disponível.
7. Produzir contrato final de dados/API e matriz de capacidades OAuth por provedor.

**Resultado da Fase 1 até aqui:** diagnóstico inicial consistente e riscos concretos identificados; auditoria ampliada de consumidores, ambientes e execução CI/Preview ainda pendente. Nenhuma alteração funcional ou de banco foi aplicada.


## 10. Complemento: identidade dos ambientes e limitações da verificação operacional

A consulta de projetos Supabase retornou:

- Projeto com nome `ClarithmIA-SaaS`, ref `gzxvyfhaxeyurdkqdvwm`.
- Projeto com nome `clarithmia@gmail.com's Project`, ref `tawvmtfqvcniaoqovpzq`.

O teste `tests/security/http-multitenant.integration.test.ts` valida explicitamente o ref `gzxvyfhaxeyurdkqdvwm` como Supabase secundário dedicado para testes HTTP. Portanto, há uma divergência entre o nome amigável do projeto e o papel indicado pelo teste. **Não assumir que o projeto chamado ClarithmIA-SaaS é produção/principal.** O vínculo efetivo Preview/Production deve ser confirmado comparando os nomes das variáveis e os IDs de projeto nos ambientes Vercel, sem revelar valores secretos.

A branch foi encontrada no GitHub, mas não foi possível obter nesta rodada o SHA atual da referência via endpoint de branch. Consequentemente, não foi feita associação confiável de CI/Preview ao HEAD. Os workflows, status e jobs associados ao HEAD atual permanecem pendentes de verificação; nenhum resultado de teste foi presumido.

## 11. Complemento: decisões de modelagem e riscos operacionais

- `organization_integrations` tem chave única composta com `external_account_id` por organização e provedor, permitindo modelar múltiplas contas do mesmo provedor se cada conta tiver identificador externo distinto.
- A UI de Sources, contudo, usa `Set<PlatformId>` e ações de desconexão por plataforma; ela não consegue representar nem gerenciar corretamente várias contas do mesmo provedor.
- O estado atual de `organization_integrations.status` e `sources.status` não é idêntico. O novo contrato precisa definir um lifecycle canônico e uma projeção de compatibilidade, em vez de sincronizar dois status divergentes informalmente.
- A API de Sources mantém uma resposta de catálogo local quando o armazenamento persistente não está configurado; quando o Supabase está configurado, a listagem persistente é autoritativa e não deve fabricar conexões. A nova tela Discover deverá vir de catálogo de capacidades, não de linhas falsas na tabela de conexões.
- A desconexão deve ser por `integrationId`, nunca apenas por `provider`, para não remover acidentalmente outras contas da mesma plataforma.

## 12. Status final desta rodada

**Auditoria parcial concluída; Fase 1 ainda aberta.** Foram examinados frontend principal, formulários, endpoints principais, camada de segredos, migrations da fundação de integrações, tabelas, políticas RLS, advisors e arquivos de teste. Permanecem pendentes: inventário completo de consumidores de Sources, mapeamento Vercel Preview/Production para cada Supabase, HEAD/CI/Preview atuais, workflows/jobs, verificação de execução local/CI, auditoria de todos os caminhos de exclusão e sincronização, e revisão de todos os provedores.

Nenhuma alteração funcional, de infraestrutura ou de banco foi aplicada nesta fase.


## 13. CI/Preview associado ao HEAD da auditoria

O HEAD atual da branch após registrar esta auditoria é:

- SHA: `5df6e07a3329cb1c1d2d78297e5761bc8f219c79`
- Mensagem: `docs: expand ClarithmIA Connect phase 1 audit findings`

Foram localizadas duas execuções disparadas por push e associadas exatamente a esse SHA:

- **ClarithmIA CI validation**, run `43854126831`, execução #435: estado observado `pending`; a consulta de jobs retornou lista vazia nessa observação. Resultado final ainda não disponível.
- **ClarithmIA Preview multi-tenant HTTP tests**, run `43854126837`, execução #178: estado observado `in_progress`. O job `Verify deployed Preview tenant isolation` estava em andamento na etapa **Resolve and verify the exact READY Vercel deployment**. Checkout do SHA exato concluído com sucesso; etapas de credenciais, instalação e testes HTTP ainda pendentes.

O workflow Preview tem controles relevantes: procura deployment Vercel READY para o SHA exato, valida que o commit pertence à branch de teste, exige Vercel Preview e verifica credenciais de duas organizações/usuários no Supabase secundário. Ainda não há resultado de teste HTTP nesta observação.

Workflow CI define lint, typecheck frontend/Vercel/API/testes, testes API, Vercel API, password/recovery, integração RLS e build; depende de oito secrets de teste e valida que o Supabase é o secundário dedicado `gzxvyfhaxeyurdkqdvwm`.

**Não declarar CI ou Preview aprovados até que as duas execuções terminem e seus jobs/steps finais sejam inspecionados.**

## 14. Complemento final: inventário de consumidores e fluxos de desconexão

### Consumidores de Sources confirmados no código

- src/App.tsx importa e renderiza SourcesView; usa o destino interno sources e o rótulo dataSources.
- src/components/AppNav.tsx registra sources como destino e usa ícone database.
- src/components/SourcesView.tsx consome GET/PATCH /api/sources, modal de conexão, status, métricas e último sync.
- src/components/IntegrationModals.tsx cria/atualiza fontes com POST /api/sources e usa /api/integrations em fluxos específicos.
- src/components/platforms.tsx mantém catálogo e rótulos.
- src/i18n/en.ts e src/i18n/pt.ts mantêm dataSources e o objeto sources.
- server/functions/sources.ts implementa GET/POST/PATCH de public.sources.
- Testes relevantes: tests/api/sources.test.ts, tests/security/http-multitenant.integration.test.ts, tests/vercel-routes.vercel.test.ts e testes de auth.

A busca literal por /rest/v1/sources, SourcesView, dataSources e sources.sources não retornou referências diretas adicionais de runtime em Reports, Inbox ou AIChat. Isso não prova ausência de dependência indireta por feedback, views, RPCs ou consultas agregadas. A aposentadoria do schema sources exige revisão SQL/joins desses domínios. A troca visual do nome pode ocorrer independentemente.

### Auditoria do disconnect

Fluxo confirmado em SourcesView.tsx:
1. O botão chama disconnect(platform), não recebe integrationId.
2. Só para webhook, chama DELETE /api/integrations?id=....
3. Para todas as plataformas, chama PATCH /api/sources com { platform, action: 'disconnect' }.
4. O backend PATCH filtra public.sources por platform + organization_id e atualiza status/connected.
5. Não há revogação OAuth nem limpeza genérica de integration_secrets no fluxo.

A rota DELETE /api/integrations?id=... existe e remove uma integração pelo par organization_id + id via deleteIntegration, mas a UI só a utiliza para webhook. O achado P0 para X está confirmado e é mais amplo: provedores que guardam tokens em organization_integrations não têm limpeza genérica no disconnect.

O teste tests/api/sources.test.ts valida que o PATCH atualiza Sources e não toca feedback, mas não verifica remoção/invalidação da integração e dos segredos. Preservar feedback é correto, porém insuficiente para validar desconexão segura.

### Modelo atual limita múltiplas contas

A UI usa Set<PlatformId>, localiza entradas por plataforma e usa platform/index como chave. O endpoint Sources faz upsert único em platform,organization_id. Isso impede representar várias contas/canais do mesmo provider, embora organization_integrations tenha índice único por organização/provedor/conta externa. A tela nova deve usar id estável e external account id de /api/integrations; sources fica como compatibilidade até migrar consumidores.

## 15. Mapeamento Vercel ↔ Supabase confirmado por configuração

Foi consultado o projeto Vercel clarithm-ia, conectado ao repositório clarithmia-Saa/ClarithmIA-. A listagem de variáveis foi feita sem descriptografar valores; nenhum segredo foi solicitado ou reproduzido.

- Production: comentários de VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY identificam o Supabase principal. O par genérico de backend SUPABASE_URL / SUPABASE_ANON_KEY está configurado para Production/Preview/Development; a associação por host não foi exposta nesta consulta.
- Preview da branch test/vercel-multitenant: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, SUPABASE_URL e SUPABASE_ANON_KEY estão vinculados ao Supabase secundário. A variável service role para esta branch também tem escopo Preview.
- Preview da branch fix/security-multitenancy: comentários identificam o Supabase secundário.
- Preview da branch migration/remove-netlify-to-vercel: comentários identificam o Supabase principal.

Fica confirmado que o Preview da branch em foco foi configurado para usar o banco secundário. Os comentários identificam Production com Supabase principal. Não foram lidos valores secretos nem modificadas variáveis. A configuração genérica de backend Production deve ser revalidada por checagem operacional segura do host, sem imprimir chaves.

## 16. Recomendação para o primeiro passo de implementação

**Primeiro passo recomendado: corrigir o ciclo de desconexão por conexão (integrationId) antes de iniciar OAuth ou redesenhar Sources.**

Escopo:
1. Alterar o contrato de desconexão para receber integrationId, não apenas platform.
2. Validar que a integração pertence à organização autenticada.
3. Quando aplicável, chamar revogação no provedor; sem endpoint de revogação, invalidar localmente com política documentada.
4. Remover/invalidar access e refresh tokens de integration_secrets e marcar a integração desconectada ou removê-la conforme política de retenção.
5. Atualizar sources sem tocar em feedback.
6. Atualizar UI para desconectar a conta exata, sem afetar outras contas do mesmo provedor.
7. Testar: dono pode desconectar; outro tenant recebe 404/403 sem side effects; tokens deixam de ser utilizáveis; feedback permanece intacto.

**Motivo:** é uma falha concreta no ciclo de vida das credenciais, reduz risco de segurança, prepara múltiplas contas e estabelece o contrato que OAuth usará depois. É menor e mais verificável do que começar pelo OAuth completo.

## 17. Encerramento da Fase 1 — resultado

A auditoria de código, modelo de dados, RLS/advisors, consumidores diretos, desconexão e configuração de ambientes está concluída em nível de leitura estática/configuração. O mapeamento confirmado é: Preview test/vercel-multitenant → Supabase secundário; Production é descrito na configuração Vercel como Supabase principal. Revisão de dependências SQL indiretas e validação final de execução CI/Preview permanecem gates operacionais antes de rollout.

**Fase 1: auditoria concluída, com ressalvas operacionais listadas.** Nenhuma correção funcional, migration, variável Vercel ou dado Supabase foi alterado. Próxima etapa: primeira correção do ciclo de desconexão descrita na seção 16.


## 8. Evolução visual aprovada e implementada — 21/11/2026

A experiência de Sources foi redesenhada visualmente como **Integrations**, preservando a rota/ID interno `sources` para evitar migração desnecessária de navegação e links.

### Direção visual
- CTA central superior em formato de pílula: **Connect your integration** (PT: **Conecte sua integração**).
- Exemplos visuais de conectores de áreas distintas: YouTube (vídeo), Zendesk (suporte) e App Store (avaliações de apps), acompanhados de affordance de acesso.
- Texto auxiliar explica que as conexões reúnem feedback e transformam sinais em inteligência útil.
- Cards escuros, discretos, com estados, contagem capturada, última sincronização e ações.

### Organização implementada
- **Connected:** conexões reais retornadas por `GET /api/sources`, com gerenciamento e desconexão preservando os fluxos anteriores.
- **Discover:** catálogo disponível baseado na lista existente de plataformas, busca local e ação de conectar/configurar.
- **Activity:** resumo do último estado/horário de sincronização por conexão. Ainda não é um histórico de eventos persistido; requer endpoint/histórico próprio para evoluir.
- **Settings:** informações de armazenamento e isolamento do workspace. Nesta etapa é uma área informativa, não um editor de políticas/credenciais.

### Arquivos alterados na branch de trabalho
- `src/components/SourcesView.tsx`
- `src/components/icons.tsx`
- `src/components/AppNav.tsx`
- `src/index.css`
- `src/i18n/en.ts`
- `src/i18n/pt.ts`

A nomenclatura visível foi atualizada em inglês e português. O identificador interno `sources` permanece por compatibilidade.

### Limitações que devem permanecer explícitas
1. A presença de uma plataforma em Discover indica que ela está no catálogo atual; não garante que OAuth, coleta ou permissões estejam plenamente operacionais.
2. Activity apresenta o estado/último sync fornecido pela API atual, não uma trilha de auditoria completa.
3. Settings é informativa nesta entrega; não altera políticas de segurança nem configurações de sincronização.
4. O CTA mostra exemplos de conectores, mas a ação abre o seletor existente para preservar o fluxo real de conexão.

### Próximos passos técnicos
- Corrigir e validar a desconexão do X de ponta a ponta, garantindo remoção/invalidação da integração e dos segredos.
- Evoluir o contrato da API para separar autorização, estado de coleta, último sync bem-sucedido, quantidade efetivamente persistida e erros.
- Implementar eventos persistidos para Activity e configurações reais por integração quando houver requisitos concretos.
- Executar build/typecheck e validar o Preview da branch antes de considerar a mudança concluída.
