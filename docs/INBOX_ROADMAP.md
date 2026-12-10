# Inbox — roadmap de implementação e operação

**Atualizado:** 10/12/2026  
**Branch:** `test/vercel-multitenant`  
**Escopo:** somente módulo Inbox.

## Estado confirmado

### Bloco A — processamento automático de IA

- [x] O gatilho `feedback_enqueue_inbox_ai` cria um job quando um feedback é inserido.
- [x] A API centralizada `/api/inbox/process` autentica com `INBOX_WORKER_SECRET` e o bypass de proteção da Vercel; não foi criada outra função serverless.
- [x] O worker reivindica no máximo 1 job por execução. A função SQL permite até 3, mas o consumidor permanece deliberadamente limitado a 1 para controlar carga.
- [x] Falhas são reagendadas com backoff exponencial limitado e até 5 tentativas. Jobs abandonados podem ser recuperados após expirar o lease.
- [x] Agendamento Supabase de teste `clarithmia-inbox-ai-worker` a cada minuto, com URL e segredos lidos do Vault. Nenhum segredo é escrito no cron command.
- [x] Verificação real em 10/12/2026: três chamadas agendadas consecutivas responderam HTTP 200, cada uma com `claimed=1, completed=1, failed=0`. A fila passou de 1 concluído/18 pendentes para 4 concluídos/15 pendentes.
- [x] A análise e o rascunho automático foram executados. O rascunho permanece pendente de revisão humana; o worker não envia respostas.
- [x] O handler de falha tem deadline curto independente para registrar retry mesmo quando a chamada de IA consome o prazo principal.
- [x] A rota permanece dentro da API centralizada em `api/index.ts`, preservando o teto de 12 funções serverless.

### Sincronização entre bancos

- [x] Banco de teste `gzxvyfhaxeyurdkqdvwm`: `pg_cron`, `pg_net`, Vault e cron do worker configurados.
- [x] Banco principal `tawvmtfqvcniaoqovpzq`: funções centrais do Inbox e retenção conferidas; extensão `pg_net` habilitada para manter a capacidade de infraestrutura equivalente.
- [ ] Não ativar o cron de IA no banco principal ainda: não há os três segredos operacionais Inbox no Vault principal nem configuração Preview/Production equivalente validada para esse banco. Não reutilizar credenciais do Preview no banco principal.
- [x] Cron diário de retenção `clarithmia-inbox-retention` permanece ativo nos dois bancos.

## Auditoria complementar — 10/12/2026 11:02 BRT

- [x] Fila no banco de teste esvaziada: 19 concluídos, 0 pendentes, 0 em processamento e 0 falhas na consulta.
- [x] `pg_cron` e `pg_net` presentes nos dois bancos.
- [x] Cron de IA ativo somente no teste; o principal não possui jobs Inbox de processamento.
- [x] Vault de teste contém os três nomes de segredos operacionais. Vault principal não contém esses segredos.
- [x] Último Preview observado READY, commit `b7c893d8022956f0fb214532456af9902b7f430f`.
- [!] A rotina `apply_inbox_retention()` redige o feedback aos 30 dias, mas não limpa `inbox_internal_comments.body` nem `inbox_ticket_comments.body`. Também não há arquivamento implementado em `inbox_feedback_state`.
- [!] A limpeza de 90 dias atualmente trata análise e sugestões, mas não cobre integralmente comentários de ticket, comentários internos e todos os corpos de respostas. Corrigir isso antes de declarar retenção completa.
- [!] A ativação no banco principal está bloqueada por isolamento de ambiente: o Vault principal está vazio para o Inbox e as credenciais Preview existentes apontam para o banco de teste. Copiar cron/segredos sem separar endpoint e credenciais faria o worker atingir o banco errado.

## Próximas etapas — apenas Inbox

### Bloco B — retenção e arquivamento
- [x] Decisão de retenção: manter a linha operacional com conteúdo e identificadores diretos irrecuperavelmente redigidos após 30 dias. Exclusão física não será usada enquanto tickets e histórico dependerem da FK com `ON DELETE CASCADE`.
- [x] Rotina `apply_inbox_retention()` ampliada nos dois bancos: redige comentários internos e de tickets aos 90 dias, limpa snapshots/corpos de respostas e dados de entrega, além de sugestões e inteligência derivada.
- [x] Preservada a linha relacional do feedback após 30 dias para não apagar tickets/histórico; o conteúdo original e identificadores diretos são redigidos.
- [ ] Validar com registros de teste controlados os casos-limite de 30/90 dias e todos os dados derivados, antes de declarar retenção encerrada.
- [x] Backend de arquivamento aplicado nos dois bancos: `is_archived`, `archived_at`, `archive_expires_at`, constraint de no máximo 90 dias, índice de expiração e RPCs autenticadas `archive_inbox_feedback`/`unarchive_inbox_feedback` com verificação de papel editor.
- [x] Rotina diária de retenção desfaz o estado de arquivado ao atingir `archive_expires_at`, sem apagar o feedback ou suas relações.
- [x] Integrar as RPCs à interface: ação arquivar/restaurar nos detalhes, ocultar arquivados da lista padrão e alternar para a visão de arquivados pelo botão junto ao contador de feedbacks.
- [ ] Validar fluxo completo com usuário editor e usuário sem permissão, inclusive estados vazios e troca entre Inbox/Arquivados.
- [ ] Validar com registros controlados os limites de 30/90 dias e idempotência da rotina.
- [ ] Validar notificações de retenção sem spam.

### Bloco C — sincronização operacional principal
- [ ] Provisionar segredos próprios no Vault principal e URL de worker apontando para deployment/ambiente ligado ao banco principal, com isolamento de credenciais e autorização explícita do ambiente.
- [ ] Ativar cron de IA no principal somente após validar endpoint, proteção Vercel, credenciais, smoke test e ausência de risco de processar dados do ambiente errado.
- [ ] Testar fila, retries e retenção nos dois bancos.

### Bloco D — experiência Inbox
- [ ] Filtros visíveis compactos por período/visão e filtros avançados discretos; hoje a interface tem apenas sentimento, canal e busca textual.
- [ ] Estados de IA: analisado, pendente, falhou e precisa sincronizar.
- [ ] Priorizar feedback sem ação solicitada e destacar tickets/solicitações de recurso.
- [ ] Manter IDs técnicos discretos nos detalhes.
- [ ] Revisar timeline, comentários, tickets e notificações.

## Limites e decisões de produto

- Feedback original: até 30 dias.
- Inteligência derivada: até 90 dias.
- Arquivamento: somente por solicitação, máximo de 90 dias.
- Rascunhos de IA nunca são enviados automaticamente; aprovação humana permanece obrigatória.
- Para volumes/picos, o worker começa com 1 job por minuto e 1 job por execução. Aumentar throughput somente após medir duração, erros, custos e concorrência.
- Comentários artificiais de anúncio/“palavra mágica para ganhar link” devem ser descartados na ingestão antes de consumir capacidade de IA.
- Alternativa futura Enterprise: inteligência anual e retenção operacional de feedbacks organizada por semestre.

## Implementação de retenção — 10/12/2026

- [x] Migration `inbox_retention_complete_related_content` aplicada no banco de teste e no principal.
- [x] Verificação nos dois bancos: rotina inclui `inbox_internal_comments`, `inbox_ticket_comments` e expiração de respostas aos 90 dias.
- [x] Cron diário de retenção continua ativo em ambos (`03:30 UTC`).
- [ ] Arquivamento manual com expiração máxima de 90 dias ainda não implementado.
- [ ] Testes de retenção com dados controlados e verificação de notificações ainda pendentes.

## Arquivamento — implementação de backend 10/12/2026

- [x] Colunas e constraint de arquivamento aplicadas no teste e principal.
- [x] RPCs autenticadas para arquivar/restaurar; autorização exige papel `editor` na organização e valida pertencimento do feedback.
- [x] Expiração automática conectada à rotina diária, com restauração do estado ao completar 90 dias.
- [x] Verificação estrutural nos dois bancos: 3 colunas, 2 RPCs, rotina com hook de expiração e cron de retenção ativo.
- [x] Interface conectada às RPCs: botão Arquivados junto ao contador, filtro de listagem e ações Arquivar/Restaurar nos detalhes.
- [ ] Teste end-to-end no Preview com autenticação e permissões reais ainda pendente.

## Registro de 10/12/2026

- Deploy Preview verificado READY no commit `ccb6fbc78017284e685f1f60163b8d1e12646e19`.
- O worker respondeu HTTP 200 em execuções acionadas pelo cron; 3 jobs concluídos nas três execuções observadas, sem falhas.
- Havia 15 jobs pendentes após o teste; o cron continua processando no ritmo conservador de 1 job/minuto.
- Nenhuma resposta foi enviada automaticamente.
- Nenhuma alteração em Production/Vercel Production.


## Ajuste visual — contador e filtros (10/12/2026)

- [x] Contador de feedbacks reposicionado na coluna esquerda do cabeçalho, junto ao título e subtítulo.
- [x] Navegação Arquivados/Voltar ao Inbox movida para dentro do card de filtros, no grupo de visualização.
- [x] Alternância preserva a lógica existente de exibir feedbacks arquivados ou ativos; filtros de sentimento, canal e pesquisa permanecem disponíveis.
- [x] Grupo de visualização responsivo em telas menores.
- [x] Validação numérica do ID no handler de arquivamento conferida; expressão regex corrigida para permitir chamada das RPCs.
- [ ] Validar visualmente em Preview desktop/mobile e testar arquivar/restaurar com usuário editor e usuário sem permissão.


## Refinamento visual do Inbox mobile — 10/12/2026

- [x] Aumentado o respiro entre subtítulo e contador de feedbacks, preservando a proximidade com o cabeçalho.
- [x] Grupo Visualização redesenhado como faixa compacta com rótulo à esquerda e controle de alternância à direita.
- [x] Estados ativo/inativo, hover e foco visível diferenciados sem transformar o controle em um botão largo isolado.
- [ ] Conferir visualmente no Preview em larguras mobile e desktop.
