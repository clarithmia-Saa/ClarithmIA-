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

## Próximas etapas — apenas Inbox

### Bloco B — retenção e arquivamento
- [ ] Decidir/implementar exclusão física do feedback original após 30 dias ou manter a linha operacional com conteúdo irrecuperavelmente redigido. Hoje a função redige o conteúdo e identificadores; não exclui fisicamente a linha, pois tickets e histórico dependem da relação.
- [ ] Garantir limpeza de todos os dados derivados de feedback após 90 dias, incluindo sugestões, snapshots, comentários/atividade e eventuais cópias em tabelas auxiliares.
- [ ] Implementar arquivamento somente por solicitação do usuário, com limite máximo de 90 dias e expiração automática; a tabela `inbox_feedback_state` atual tem `is_resolved`, `is_roadmap`, `is_escalated`, mas não tem `archived_at`.
- [ ] Validar notificações de retenção sem spam e a idempotência da rotina.

### Bloco C — sincronização operacional principal
- [ ] Configurar segredos próprios e URL correta para o ambiente principal, com isolamento de credenciais e autorização explícita do ambiente.
- [ ] Ativar cron de IA no principal somente após validar endpoint, proteção Vercel, credenciais, smoke test e ausência de risco de processar dados do ambiente errado.
- [ ] Testar fila, retries e retenção nos dois bancos.

### Bloco D — experiência Inbox
- [ ] Filtros visíveis compactos por período/visão e filtros avançados discretos.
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

## Registro de 10/12/2026

- Deploy Preview verificado READY no commit `ccb6fbc78017284e685f1f60163b8d1e12646e19`.
- O worker respondeu HTTP 200 em execuções acionadas pelo cron; 3 jobs concluídos nas três execuções observadas, sem falhas.
- Havia 15 jobs pendentes após o teste; o cron continua processando no ritmo conservador de 1 job/minuto.
- Nenhuma resposta foi enviada automaticamente.
- Nenhuma alteração em Production/Vercel Production.
