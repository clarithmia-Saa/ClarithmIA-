# Pesquisa — provedores de atendimento ao cliente

**Projeto:** ClarithmIA  
**Data:** 21/11/2026  
**Branch de referência:** `test/vercel-multitenant`  
**Status:** Pesquisa inicial / candidatos para avaliação — nenhuma integração foi implementada ou validada nesta etapa.

## Contexto

A ClarithmIA já considera/possui integração com **Zendesk**. Foram identificados cinco provedores semelhantes que podem ampliar as fontes de feedback de atendimento ao cliente:

1. **Freshdesk** — https://www.freshworks.com/freshdesk/
2. **Intercom** — https://www.intercom.com/
3. **Zoho Desk** — https://www.zoho.com/desk/
4. **Help Scout** — https://www.helpscout.com/
5. **Gorgias** — https://www.gorgias.com/

Essas plataformas centralizam, em diferentes combinações, tickets, e-mails, chats, mensagens e histórico de atendimento. O tipo e a disponibilidade dos dados variam por produto, endpoint, plano e permissões concedidas.

## Potencial para a ClarithmIA

| Provedor | Potencial de feedback | Observação inicial |
|---|---|---|
| Freshdesk | Muito alto | Helpdesk generalista; investigar tickets, conversas, respostas e histórico |
| Intercom | Muito alto | Atendimento conversacional; investigar conversas, mensagens e eventos disponíveis |
| Zoho Desk | Alto | Helpdesk multicanal; investigar tickets, comentários e histórico |
| Help Scout | Alto | Caixa compartilhada e conversas; potencial para feedback qualitativo |
| Gorgias | Alto, especialmente e-commerce | Atendimento de lojas virtuais; investigar mensagens e contexto de pedidos |

**Ordem sugerida para investigação:** Freshdesk, Intercom, Zoho Desk, Help Scout e Gorgias. Esta é uma priorização preliminar baseada no potencial de variedade de feedback, não em uma auditoria técnica ou confirmação de acesso às APIs.

## Pergunta obrigatória para cada integração

> Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?

Antes de aprovar qualquer integração, responder com evidências:

- A API oficial permite ler tickets/conversas e mensagens relevantes?
- É possível coletar mensagens do cliente e respostas do atendente, preservando autoria e encadeamento?
- Há acesso ao histórico ou somente a eventos recentes?
- Quais permissões, escopos, verificações ou aprovações são exigidos?
- Existem limites de taxa, paginação, retenção ou restrições por plano?
- A empresa usuária consegue autorizar legitimamente o acesso aos próprios dados?
- Os dados retornados têm contexto suficiente para gerar classificação, tendências e insights confiáveis?

## Cuidados de produto e conformidade

- Não presumir acesso irrestrito a conversas de clientes. A coleta deve se limitar às contas e aos dados autorizados pela organização que conectou o serviço.
- Verificar requisitos de consentimento, privacidade, retenção e tratamento de dados pessoais antes de armazenar ou processar conteúdo.
- Não prometer suporte a todos os canais de cada provedor: confirmar endpoint, permissões e cobertura real.
- Diferenciar na interface conexão autorizada de coleta operacional. Uma integração conectada não significa necessariamente que todos os tipos de feedback estejam disponíveis.
- Exibir um informativo curto quando houver limitações relevantes de canal, histórico, permissões ou tipo de mensagem.

## Próxima etapa recomendada

Começar pelo **Freshdesk**: consultar a documentação oficial da API e mapear endpoints de tickets, conversas, comentários/respostas, usuários, paginação, webhooks, autenticação e limites. Em seguida, fazer uma prova de viabilidade sem alterar integrações existentes.

Repetir o mesmo processo para os demais provedores antes de escolher a ordem de implementação. Manter Zendesk como referência comparativa, sem presumir equivalência entre os modelos de dados.

## Ideia comercial registrada

**Inteligência de atendimento:** transformar tickets e conversas autorizadas em temas recorrentes, causas de insatisfação, dúvidas frequentes, evolução de problemas e oportunidades de melhoria de produto/serviço.

Frase de posicionamento sugerida:

> Cada conversa com o cliente pode revelar algo que sua empresa precisa melhorar.

---

*Este documento registra a pesquisa inicial da conversa. Os cinco nomes são candidatos ainda não validados tecnicamente na ClarithmIA; não representam integrações concluídas nem confirmação de permissões ou cobertura de API.*
