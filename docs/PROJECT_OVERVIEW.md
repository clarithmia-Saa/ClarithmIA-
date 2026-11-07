# ClarithmIA

## Visão geral
ClarithmIA é uma plataforma SaaS de inteligência de feedback e experiência do cliente. O objetivo é reunir opiniões recebidas de diferentes canais, organizar e analisar esse conteúdo e transformá-lo em indicadores e insights úteis para equipes e organizações.

## Principais módulos
- **Contas e organizações:** cadastro, autenticação, onboarding, membros e permissões.
- **Fontes de dados:** conexão de canais, ingestão, normalização e persistência de feedbacks.
- **Análise:** classificação de sentimento, temas, intenção, urgência e identificação de prioridades.
- **Painéis e relatórios:** inbox, filtros, métricas, tendências e relatórios executivos.
- **Integrações:** conectores e webhooks para receber dados de serviços externos.
- **Planos e notificações:** limites por plano, cobrança e comunicações transacionais.

## Arquitetura
- **Frontend e backend:** aplicação web e funções de API hospedadas na Vercel.
- **Dados e autenticação:** Supabase, incluindo PostgreSQL, Auth e políticas de acesso.
- **Email transacional:** integração planejada/avaliada com Resend; domínio próprio e configuração SMTP personalizada dependem da disponibilidade de um domínio.
- **CI e validação:** GitHub Actions, testes automatizados e Preview Deployments da Vercel.

## Segurança e isolamento
O sistema é multi-organização (multi-tenant). Os dados e operações devem respeitar o contexto da organização, suas associações e permissões. Políticas RLS, validação de autorização no backend e testes de isolamento entre organizações são requisitos essenciais. Segredos de servidor nunca devem ser expostos ao frontend.

## Plano de evolução
1. Consolidar a migração de Netlify para Vercel e validar CI, build, rotas e Preview.
2. Validar a integração com Supabase em ambiente isolado, incluindo schema, migrations, Auth, RLS e variáveis de ambiente.
3. Testar isolamento multi-tenant com usuários e organizações distintos.
4. Validar ingestão, persistência, deduplicação e conectores com contas de teste.
5. Completar e avaliar análises de IA, painéis, relatórios e exportações.
6. Finalizar planos, cobrança, limites, emails e notificações.
7. Preparar produção com domínio, observabilidade, backups, segurança, testes de carga e plano de rollback.

## Estratégia de branches e releases
A branch `migration/remove-netlify-to-vercel` é o ambiente de integração e validação das mudanças. Cada fase deve ser implementada e testada nela primeiro. Após revisão, CI e Preview aprovados e autorização explícita, a fase pode ser integrada à `main` por merge controlado. A `main` deve permanecer estável e não receber alterações não validadas. Mudanças de banco devem ser testadas em projeto/branch Supabase isolado; o projeto Supabase principal e a produção não devem ser alterados durante a validação.

## Estado e limites
Este documento é uma visão geral do produto e do processo de desenvolvimento, não uma declaração de que todos os módulos estão concluídos. O status de cada fase deve ser confirmado por testes, revisões e evidências atuais do repositório e dos ambientes.
