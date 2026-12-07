# Reports — Etapa 2: Exportações CSV e PDF

Status: exportações CSV/PDF implementadas; CI geral #2167 aprovada no código da branch e Preview READY. Validação final do CSV no Excel móvel e regressão visual continuam pendentes.
Branch autorizada: `test/vercel-multitenant`
Branch `main`: fora do escopo.

## Feedback de uso real

- Os botões de exportação funcionam.
- PDF foi confirmado pelo usuário como perfeito; não alterar o PDF nesta correção.
- CSV baixava, mas no Excel móvel aparecia concentrado em uma única coluna.

## Correção CSV

- Adicionada a diretiva `sep=;` para PT-BR e `sep=,` para EN-US, antes do cabeçalho, para orientar o Excel sobre o delimitador.
- BOM UTF-8 e CRLF são emitidos como caracteres reais (construídos por códigos de caractere, evitando escapes literais).
- Mantida tabela retangular com cinco colunas estáveis: seção, indicador, quantidade, percentual e detalhes.
- Aspas internas duplicadas e campos encapsulados; vírgulas e ponto e vírgula dentro de valores não deslocam colunas.
- Valores nulos de percentual permanecem vazios; zero continua sendo zero real.
- Quando o período não tem feedback, o CSV informa isso explicitamente e não apresenta distribuições artificiais.
- Proteção contra injeção de fórmulas em planilhas mantida.

## Escopo e segurança

A exportação usa somente o snapshot Reports já carregado e autorizado pela sessão/tenant. Nenhuma consulta adicional, service_role, migration ou alteração de banco foi introduzida. NPS e resolução continuam indisponíveis. PDF não foi modificado nesta correção.

## Validação

Testes cobrem BOM/CRLF reais, diretiva de delimitador, parsing com aspas, linhas retangulares, delimitadores dentro de campos, valores nulos, ausência de dados e formula injection. CI e Preview devem passar no SHA da correção antes da validação final no Excel móvel.


## Shared AI Studio library decision (2026-11-27)

Reports remains the analytics/report library and download destination. Chat IA's `+` is a second entry point to the same AI Studio renderer. Exports from either module create tenant-scoped artifacts that appear in the shared Reports library; exporting another format from the same snapshot does not rerun analysis. Historical artifacts are preserved.

The `ai_artifacts` metadata table and private `ai-artifacts` Storage bucket were created and verified on the test and primary Supabase projects. See `docs/AI_STUDIO_ARCHITECTURE.md`. Existing CSV/PDF behavior remains the baseline and must not regress.


## Nova ramificação do roadmap: Reports — biblioteca e entrega de arquivos

**Decisão de arquitetura registrada em 07/12/2026:** a área de downloads/biblioteca de arquivos é um subsistema pertencente ao módulo Reports, definido pelo propósito de organizar, disponibilizar e entregar arquivos. Não deve ser tratada como parte interna do AI Studio, ainda que receba arquivos produzidos por ele.

### Diagnóstico do estado atual

- A biblioteca está visualmente dentro de `ReportsView.tsx`, mas seu cabeçalho a identifica como `AI STUDIO / Arquivos gerados`.
- A listagem, download, arquivamento, restauração e exclusão chamam diretamente `/api/ai/artifacts`, acoplando a interface Reports à API nomeada para AI Studio.
- A geração das exportações nativas de Reports (CSV/PDF) também chama `/api/ai/artifacts` com `source: 'reports'`; os arquivos terminam na mesma tabela/bucket compartilhados.
- O cliente faz duas consultas fixas (recentes e arquivados) com `limit=100`; a API aceita no máximo 100 e não expõe paginação/cursor. Não há busca textual na biblioteca.
- A descoberta de workspace exige exatamente uma membership. Contas com múltiplas organizações recebem `WORKSPACE_UNAVAILABLE`, sem seletor nesta área.
- Os filtros por formato são calculados apenas sobre a lista ativa carregada; a interface não oferece filtros por origem/módulo, período ou autor.
- A biblioteca e as exportações são implementadas dentro de um componente que também cuida da análise/visualização de Reports, misturando responsabilidades de UI.
- A API de artefatos já implementa isolamento por organização, armazenamento privado, checksum, download, archive/restore/delete e retenção de itens arquivados. Esses recursos devem ser preservados e reutilizados; não presumir que precisam ser reescritos.
- A API aceita formatos adicionais no catálogo, mas os renderizadores estruturados atuais confirmados são CSV, XLSX e PDF; PPTX/DOCX/PNG ainda não devem ser apresentados como formatos geráveis até terem renderizadores e validação próprios.

### Conclusão

A hipótese do usuário está confirmada: existe uma biblioteca de downloads em Reports, porém ela não é um subsistema independente. Hoje é uma interface Reports sobre a API/bucket/tabela de artefatos do AI Studio. A arquitetura compartilhada de armazenamento é útil, mas a dependência nominal e funcional da API AI Studio e as limitações de listagem/workspace precisam ser revistas.

### Roadmap dedicado — Reports File Library & Delivery

1. **Fase R1 — Especificação e inventário**
   - Definir Reports como proprietário da experiência de biblioteca, gestão e entrega.
   - Separar claramente exportações analíticas nativas de Reports e arquivos publicados por outros módulos.
   - Definir metadados comuns: origem/módulo, tipo, formato, título, descrição, autor, organização, data, tamanho, integridade, estado e política de retenção.
   - Mapear permissões por papel e comportamento multi-workspace.

2. **Fase R2 — Desacoplamento de arquitetura**
   - Criar contrato neutro de arquivo/artefato e serviço compartilhado de persistência/download.
   - Criar API lógica pertencente ao Reports para listar/consultar/baixar/arquivar/restaurar/excluir arquivos; manter compatibilidade com os registros atuais.
   - AI Studio passa a publicar arquivos pelo contrato compartilhado, sem controlar a biblioteca Reports.
   - Evitar duplicação de storage e migrations prematuras: avaliar primeiro reaproveitamento da tabela `ai_artifacts` e bucket privados atuais com uma camada de domínio neutra. Só propor migração se o contrato exigir.

3. **Fase R3 — Biblioteca funcional completa**
   - Paginação real no servidor (cursor/offset estável), total/hasMore e limites previsíveis.
   - Busca por título/descrição; filtros por formato, origem, período, autor e estado.
   - Seletor de organização para usuários multi-tenant, respeitando memberships e papéis.
   - Exibir estados vazios, carregamento, falhas recuperáveis, tamanho, origem e data.
   - Ações consistentes de download, arquivamento, restauração e exclusão, com confirmação e feedback.
   - Política de retenção visível e alinhada à execução real do backend; não exibir contagem de dias sem fonte confiável.

4. **Fase R4 — Entrega e compatibilidade**
   - Download com nome de arquivo seguro, extensão/MIME corretos e Content-Disposition fornecido pelo servidor.
   - Verificar checksum e integridade antes de disponibilizar o arquivo.
   - Testar CSV, XLSX e PDF nos leitores desktop e móveis.
   - Diferenciar arquivos apenas armazenados de formatos efetivamente geráveis.
   - Interface responsiva para celular e desktop, com ações acessíveis e sem depender de estilos inline desatualizados.

5. **Fase R5 — Segurança e ciclo de vida**
   - Testes de isolamento entre organizações para listagem, metadados, download e mutações.
   - Validar autorização de viewer/editor/admin para cada ação.
   - Garantir que falha ao remover Storage não apague metadados indevidamente (e vice-versa); definir recuperação/idempotência.
   - Testar expiração/retention, restauração e exclusão definitiva.
   - Não expor URLs privadas permanentes nem credenciais.

6. **Fase R6 — Validação e liberação**
   - Testes unitários/API, integração multi-tenant, regressão das exportações atuais e testes de interface.
   - Validar com arquivos originados em Reports, AI Studio e futuras integrações.
   - Confirmar CI, Preview e experiência em celular/desktop antes de liberar.

### Limites arquiteturais obrigatórios

- Reports é responsável pela experiência e pelo ciclo de vida da biblioteca/entrega.
- AI Studio é responsável pela inteligência editorial e pela produção/renderização dos materiais.
- Outros módulos podem publicar arquivos pelo contrato comum, sem depender do AI Studio.
- Compartilhar armazenamento não significa compartilhar propriedade de domínio.
- Manter o dispatcher/API centralizado e o teto de 12 funções serverless Vercel.
- Não fazer migration Supabase antes de demonstrar necessidade; se necessária, aplicar primeiro no projeto TESTE e sincronizar o PRINCIPAL.
- Preservar os arquivos históricos já existentes e migrar logicamente sem perda ou duplicação.

### Ideia comercial anotada

Reports pode evoluir para uma **Central de Arquivos e Entregas**, onde o usuário encontra materiais produzidos por diferentes áreas da ClarithmIA, com origem, histórico, permissões e download confiável.

Frase de posicionamento: **“Reports organiza o conhecimento e garante que cada entrega esteja onde o usuário precisa.”**


### Verificação da biblioteca e situação atual — 07/12/2026

- CI geral #2167 no SHA `7c579db` foi concluída com sucesso: lint, typechecks, testes API, testes RLS Supabase, build e benchmarks de relevância de Knowledge em TESTE/PRINCIPAL.
- Vercel Preview do mesmo SHA `7c579db` está READY. Isso confirma deploy/build, não substitui a validação funcional com usuários e leitores de arquivos.
- Workflow de integração HTTP multi-tenant #1434 falhou: 17 de 19 testes. Os erros observados foram HTTP 500 genérico do Vercel em endpoints de feedback/Chat IA, inclusive chamadas reais Groq. A falha é externa à biblioteca/renderer até que logs de runtime provem o contrário; manter como bloqueio separado.
- A biblioteca atual ainda faz duas chamadas fixas com `limit=100` (ativos/arquivados); a API limita a 100 e não implementa paginação/cursor nem busca. O componente exige exatamente uma membership e não tem seletor de organização.
- A experiência de biblioteca está dentro de `ReportsView.tsx`, mas identificada visualmente como AI Studio; operações de listagem/download/archive/restore/delete chamam diretamente `/api/ai/artifacts`. As exportações nativas de Reports também publicam nessa API, usando `source: 'reports'`.
- A API atual já fornece isolamento por organização, Storage privado, checksum, Content-Disposition, archive/restore/delete e retenção de itens arquivados. Preservar esses comportamentos durante o desacoplamento.
- A separação de domínio e o roadmap dedicado R1–R6 foram registrados nesta documentação. Nenhuma alteração de código, API, schema ou banco foi feita nesta etapa.
- A branch `test/vercel-multitenant` está 12 commits à frente e 0 atrás da `main`; a `main` permanece intocada.


## Correção de escopo — Central de Exportação Reports e destino dos arquivos — 07/12/2026

A área discutida pelo usuário é a **Central de Exportação do Reports** (onde hoje existem as opções PDF e CSV), não uma biblioteca/histórico de arquivos do Reports.

- Reports é dono da experiência de exportação: opções, configurações, seleção do conteúdo/snapshot, solicitação e entrega imediata do arquivo.
- A produção usa o motor compartilhado do AI Studio: inteligência editorial, composição, renderizadores e validação.
- **Todo arquivo gerado pelo exportador do Reports deve ser salvo no módulo AI Studio**, na mesma área de arquivos gerados que recebe os materiais dos demais fluxos.
- Na área de arquivos do AI Studio, os arquivos originados no Reports devem permitir download posterior, arquivamento, restauração e exclusão, respeitando permissões e workspace.
- O Reports não deve criar uma biblioteca paralela nem manter cópia/registro duplicado. A origem deve ser identificada como Reports (por exemplo, `source: 'reports'`) no artefato compartilhado.
- A exportação continua disponível diretamente no Reports: o usuário não precisa abrir o AI Studio para gerar ou baixar inicialmente o arquivo. A área AI Studio é o local de armazenamento e gestão posterior.

Fluxo: **Reports (solicita e entrega) → AI Studio (produz e armazena) → arquivos gerados do AI Studio (gerir, arquivar, restaurar, excluir ou baixar novamente)**.

### Retificação do roadmap anterior de biblioteca

A seção anterior “Reports File Library & Delivery” e suas fases R1–R6 foram uma interpretação incorreta do pedido. Não devem ser tratadas como decisão de produto nem implementadas como biblioteca própria do Reports. Requisitos de busca, paginação, filtros e ciclo de vida dos artefatos, caso necessários, pertencem à evolução da área de arquivos do AI Studio. A Central de Exportação Reports permanece uma experiência própria e separada, conectada ao serviço compartilhado de produção e armazenamento do AI Studio.
