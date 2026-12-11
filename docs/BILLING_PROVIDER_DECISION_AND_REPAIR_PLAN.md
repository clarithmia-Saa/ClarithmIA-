# Billing — decisão de provedor e plano de correção

Data da investigação: 2026-11-23  
Branch analisada: `test/vercel-multitenant`  
Repositório: `clarithmia-Saa/ClarithmIA-`

## Decisão comercial/operacional: Creem futuramente

A ClarithmIA pretende utilizar a **Creem** como provedora de pagamentos quando o site estiver pronto para passar pela verificação comercial da plataforma. Por enquanto:

- Não criar conta Creem apenas para desbloquear desenvolvimento.
- Não solicitar nem armazenar API keys de teste ou produção.
- Não implementar checkout real, cobranças ou webhooks Creem nesta fase.
- Não apresentar a assinatura simulada como pagamento efetivamente realizado.
- Manter a arquitetura preparada para conectar um provedor externo depois, sem acoplar regras de planos e permissões à Creem.
- Reavaliar a abertura da conta quando houver domínio próprio, site público suficientemente completo, páginas legais e informações comerciais consistentes.
- Quando chegar essa etapa, validar com a Creem a elegibilidade do SaaS de análise de feedbacks e insights gerados por IA textual.

## Estado encontrado

### Front-end

Arquivos analisados: `src/components/BillingView.tsx`, `src/components/PlanGrid.tsx`, `src/components/PricingPage.tsx` e `src/App.tsx`.

1. `BILLING_DEFAULT` inicia qualquer workspace com plano `pro`, ciclo mensal e status `active`. Isso faz a interface sugerir uma assinatura Pro ativa sem evidência de pagamento.
2. O estado de Billing é mantido em React (`useState` no Dashboard). Não há carregamento ou persistência de assinatura no Supabase.
3. Upgrade/downgrade chama `onBillingChange` e altera somente o estado local. Não existe checkout nem confirmação externa.
4. Cancelamento e retomada também alteram apenas o estado local.
5. Uso de feedback é fixo em `12.842`; a data de renovação está hardcoded em 14/11/2026. Essa data já está no passado na data desta investigação (23/11/2026).
6. A interface exibe um cartão Visa terminado em 4242 e detalhes de próxima fatura que são dados demonstrativos, não dados de pagamento reais.
7. Os limites e preços são constantes no front-end (`PlanGrid.tsx`): Free/Pro/Ultra, assentos e volume de feedback. Eles não são uma fonte confiável de autorização.
8. A Pricing Page direciona o usuário para cadastro/Billing, mas não inicia uma transação.

### Banco de dados

Consulta somente leitura realizada em 23/11/2026 nos projetos Supabase de teste (`gzxvyfhaxeyurdkqdvwm`) e principal (`tawvmtfqvcniaoqovpzq`).

- Ambos possuem tabelas de organização (`organizations`, `organization_members`, `organization_settings`, `organization_invites`, `organization_integrations`).
- Nenhuma tabela de billing, subscription, invoice, payment, plan ou usage foi encontrada.
- Nenhuma alteração foi feita nos bancos.

### Backend e Vercel

- O roteamento de API está centralizado em `api/index.ts`, com rewrites em `vercel.json`.
- O dispatcher documenta explicitamente a estratégia de uma única Vercel Serverless Function para não consumir o limite de 12 funções do plano Hobby.
- Não existe rota de Billing no dispatcher atual.
- Qualquer endpoint futuro de Billing deve ser adicionado ao dispatcher/função existente, sem criar uma função serverless independente por rota.
- Deployment Preview mais recente consultado: estado READY, branch `test/vercel-multitenant`, commit `74cc5dcd11c4fa51b42b64499e478b7c40a5b60b`. Nenhuma publicação foi disparada por esta investigação.

## Diagnóstico

O Billing atual é uma **demonstração visual e local**, não um sistema de assinatura. O risco principal não é apenas a ausência de gateway: é a interface conceder visualmente Pro ativo por padrão e permitir alterar o plano sem persistência nem validação no servidor. Nenhum recurso pago deve depender desses valores do React.

## Plano de correção recomendado

### Fase 1 — contrato de planos e estado confiável

1. Definir um catálogo único de planos/limites, versionado no backend ou em configuração compartilhada validada.
2. Definir assinatura por organização (tenant), não por usuário individual.
3. Criar modelo persistente mínimo: catálogo/versão de plano, assinatura da organização, estado de ciclo, período atual, cancelamento agendado, provedor externo e identificadores externos opcionais.
4. Definir estados internos explícitos (por exemplo: `trialing`, `active`, `past_due`, `canceling`, `canceled`, `expired`) e regras para transições.
5. Não inferir pagamento pelo plano selecionado no front-end. O servidor/banco é a autoridade.

### Fase 2 — modo de desenvolvimento sem gateway

1. Criar um provedor simulado exclusivamente para Preview/desenvolvimento, com ativação controlada por configuração server-side.
2. Permitir simular mudança de plano, cancelamento, retomada e eventos de ciclo, deixando claro na interface que são simulações.
3. Não permitir que o modo simulado seja ativado em produção por parâmetro enviado pelo navegador.
4. Registrar eventos simulados de forma idempotente para exercitar o mesmo fluxo de atualização que futuramente receberá webhooks.
5. Substituir números e datas fixas por dados reais de uso/período ou estados vazios honestos; remover o cartão Visa fictício e não exibir faturas inexistentes.

### Fase 3 — enforcement multi-tenant

1. Criar funções/consultas server-side para resolver plano e limites da organização autenticada.
2. Aplicar limites no backend nos pontos de ingestão/criação de feedback, convites/assentos, relatórios e demais recursos limitados.
3. Garantir isolamento por `organization_id`, RLS e validação de papel/permissão.
4. Definir comportamento de excedente e downgrade (por exemplo, bloquear novas ações sem apagar dados existentes).
5. Testar que um membro comum não pode alterar plano, que um admin não pode alterar a assinatura de outra organização e que IDs enviados pelo cliente não permitem troca de tenant.

### Fase 4 — preparar integração externa, sem conectar Creem ainda

1. Definir interface interna de provedor para checkout, portal e normalização de eventos.
2. Manter IDs de cliente/produto/assinatura externos opcionais e isolados da regra de acesso.
3. Reservar a rota de webhook no dispatcher atual, validando assinatura e corpo bruto quando um provedor for escolhido.
4. Implementar idempotência, logs sem dados sensíveis e reconciliação de estado.
5. Quando a ClarithmIA estiver pronta para verificação, configurar Creem Sandbox e validar checkout/webhooks; só depois planejar produção.

## Critérios de aceite

- Uma organização recém-criada não recebe Pro ativo por padrão.
- Plano e assinatura persistem após reload, logout/login e em diferentes membros do mesmo workspace.
- O estado do plano não pode ser alterado diretamente pelo navegador.
- Limites são verificados no backend e isolados por organização.
- A simulação é claramente identificada e impossível de ativar em produção por manipulação do cliente.
- Cancelar/retomar e eventos repetidos produzem estados consistentes.
- Billing não adiciona uma nova Vercel Serverless Function; permanece dentro do dispatcher centralizado.
- Os dois projetos Supabase ficam sincronizados por migrations revisadas, primeiro teste e depois principal.
- Nenhuma API key ou conta Creem é necessária para concluir as fases 1–3.

## Escopo desta investigação

Somente leitura em código, Vercel e bancos. Não houve alteração de código, schema, variáveis de ambiente ou deployments.


## Progresso de implementação — Fase 1

Autorizada em 23/11/2026 e implementada inicialmente na branch `test/vercel-multitenant`.

- Criadas `public.billing_plans` e `public.organization_subscriptions` nos dois Supabase (teste primeiro, principal em seguida).
- Inseridos os planos Free, Pro e Ultra com os preços e limites que já constavam no catálogo visual.
- Criada assinatura interna Free para cada organização existente e trigger para organizações futuras.
- RLS habilitada nas duas tabelas; planos ativos são legíveis por usuários autenticados e assinatura é legível apenas por membros da organização. Nenhum acesso de escrita foi concedido a usuários autenticados.
- BillingView passou a consultar catálogo, assinatura, total de feedbacks e quantidade de membros do tenant, removendo o plano Pro ativo por padrão, a renovação fixa e o cartão Visa fictício.
- Upgrade/downgrade e checkout não simulam mais uma cobrança ou mudança de assinatura; a interface informa que a operação ainda não está disponível.
- Nenhuma função Serverless nova foi criada. O Billing lê dados com Supabase e RLS, preservando o dispatcher centralizado.
- Verificação de contagem: teste = 3 planos, 4 assinaturas para 4 organizações, 0 organizações sem assinatura; principal = 3 planos, 2 assinaturas para 2 organizações, 0 organizações sem assinatura.
- Migration versionada no repositório como `20261123181900_billing_foundation.sql`. A execução via ferramenta Supabase já registrou a mesma migração como `billing_foundation` nos dois bancos (cada projeto atribuiu seu próprio timestamp). O arquivo versionado é idempotente e pode ser aplicado em uma instalação nova.
- Deployment Preview da última revisão foi solicitado automaticamente, mas permanecia em estado QUEUED na última consulta. Não declarar build validado até que Vercel informe READY.

### Ainda pendente

- Teste real de sessão no browser e validação do carregamento da aba Billing.
- Confirmar build TypeScript/produção pelo deployment READY.
- Fase 2: modo de simulação restrito a Preview/desenvolvimento, com auditoria e sem possibilidade de ativação pelo cliente em produção.
- Fase 3: enforcement de limites no backend nos fluxos de feedback e membros.
- Fase 4: interface de provedor externo, checkout/webhooks e integração Creem somente quando aprovada para onboarding.


### Complemento da Fase 3 — enforcement no banco

- Adicionados triggers no banco para impedir que o tenant ultrapasse o limite mensal de feedbacks e o limite de assentos do plano efetivo.
- O plano efetivo volta a Free quando a assinatura está cancelada/expirada ou o período pago terminou; `past_due` mantém o plano durante o período de tolerância ainda válido.
- Upserts idempotentes de feedback não consomem uma nova unidade do limite.
- Limites ilimitados (`NULL`) permanecem sem bloqueio.
- Teste transacional executado no Supabase de teste: 1.001º feedback do mês foi bloqueado pelo limite Free de 1.000; organização de prova removida e nenhum registro de teste permaneceu.
- Teste transacional executado no Supabase de teste: ao reduzir temporariamente o limite Free para 1 assento, a segunda associação foi bloqueada; o limite foi restaurado para 3 e a organização de prova foi removida.
- Os três triggers (assinatura padrão, limite de feedback e limite de assentos) foram confirmados nos dois bancos.


### Fase 2 — simulação de assinatura no Preview

- Criada tabela `billing_events` para registrar alterações simuladas com organização, ator, tipo de evento, payload e chave de idempotência.
- Criada RPC interna `simulate_billing_action`, executável somente por `service_role`, com atualização transacional da assinatura e registro do evento.
- Criada rota `POST /api/billing/simulate`, roteada pelo dispatcher já existente. Exige sessão Supabase válida, papel admin, `VERCEL_ENV=preview` e `BILLING_SIMULATION_ENABLED=true`.
- A interface recebe o recurso de simulação somente com `VITE_BILLING_SIMULATION_UI=true`. Os dois env vars foram criados apenas para Preview da branch `test/vercel-multitenant`; não foram adicionados a Production.
- Upgrade/downgrade, cancelamento e retomada simulados atualizam o Supabase e geram eventos. Nenhuma cobrança ou checkout externo é iniciado.
- Teste transacional da RPC executado no banco de teste: Free → Pro anual → canceling → active → Free. Estado final restaurado e eventos temporários removidos.
- A simulação recusa assinatura cujo provedor seja externo; não sobrescreve estado Creem.

### Estado das fases

- Fase 1: concluída — catálogo e assinatura persistentes, Billing ligado à organização.
- Fase 2: implementada — simulação auditada e restrita ao Preview.
- Fase 3: enforcement de feedback e assentos no banco implementado e testado no banco de teste.
- Fase 4: preparada parcialmente — coluna/provider e identificadores externos reservados; checkout Creem, webhooks e reconciliação externa permanecem para quando a conta estiver pronta.

### Correção do medidor de uso mensal — 23/11/2026

- Ajustado BillingView.tsx para contar feedbacks somente entre o início do mês UTC atual (inclusive) e o início do próximo mês (exclusive), alinhando o número exibido com a janela mensal aplicada pelo trigger BILLING_FEEDBACK_LIMIT_REACHED.
- O medidor de assentos continua contando os membros atuais da organização, conforme o limite de seats.
- A proteção de limites no banco permanece como autoridade; o medidor é informativo e não substitui o bloqueio server-side.
- Nenhuma alteração de schema ou nova função Serverless foi necessária.

### Renomeação comercial — Ultra para Business (11/12/2026)

- Decisão aprovada: o antigo plano Ultra passa a se chamar Business; não existe um quarto plano.
- Código canônico no catálogo, interface e backend: `business`. O código legado `ultra` não é mais aceito.
- Preços preservados: US$ 149/mês e equivalente anual de US$ 119/mês.
- Limites preservados: membros e volume de feedback ilimitados.
- Migration versionada: `supabase/migrations/20261211220000_rename_ultra_plan_to_business.sql`.
- Migration aplicada no TEST (`20261211221755`) e depois no Production (`20261211221837`).
- Verificação pós-migração nos dois bancos: catálogo contém somente Free, Pro e Business; preços/limites idênticos; zero plano e zero assinatura com código Ultra.
- Nenhuma assinatura existente estava no plano Ultra em qualquer banco; não foi necessário converter assinaturas. Os registros históricos de eventos de cobrança foram preservados.
- RPC `simulate_billing_action` e constraint `billing_plans_code_check` atualizadas para aceitar Business e rejeitar Ultra.
- CI GitHub Actions após a renomeação: run `48887995964`, concluído com sucesso em lint, typechecks, testes API, testes de senha, RLS, build e benchmarks/paridade TEST/Production.
- Nenhuma nova função serverless foi criada; Vercel permanece fora do gate operacional.
