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


## Decisão vigente: Central de Exportação Reports e arquivos AI Studio — 07/12/2026

Reports é proprietário da Central de Exportação: interface, opções de formato, configurações, escopo/snapshot, solicitação e download inicial. O motor compartilhado do AI Studio realiza a inteligência editorial, composição, renderização e validação.

Todos os arquivos produzidos pelo exportador do Reports são persistidos como artefatos do AI Studio, identificados pela origem `source: 'reports'`, e aparecem na área de arquivos gerados do AI Studio. É nessa área que o usuário baixa novamente, arquiva, restaura e exclui os arquivos. Reports não mantém biblioteca paralela nem duplica registros.

O fluxo é: **Reports solicita e entrega inicialmente → AI Studio produz e armazena → área de arquivos AI Studio faz a gestão posterior**.

### Observações técnicas históricas (não constituem decisão de produto)

- A tabela `ai_artifacts` e o bucket privado `ai-artifacts` foram criados e verificados nos projetos Supabase de teste e principal.
- A inspeção anterior encontrou listagem, download, arquivamento, restauração e exclusão dentro de `ReportsView.tsx`, embora a interface estivesse identificada como “AI STUDIO / Arquivos gerados”. Esse acoplamento deve ser corrigido movendo a gestão posterior para a área de arquivos do AI Studio, preservando os contratos e registros existentes.
- O cliente tinha consultas fixas para ativos/arquivados com `limit=100`; a API também limita a 100 e não oferece paginação/cursor nem busca. São itens de evolução da área de arquivos AI Studio, não da Central de Exportação Reports.
- A descoberta de workspace exigia exatamente uma membership. O tratamento multi-workspace deve ser resolvido na experiência de arquivos AI Studio.
- A API já implementa isolamento por organização, Storage privado, checksum, Content-Disposition, archive/restore/delete e retenção de itens arquivados. Preservar e testar esses comportamentos.
- Os renderizadores estruturados atuais confirmados são CSV, XLSX e PDF. PPTX/DOCX/PNG não devem aparecer como formatos geráveis até terem renderizadores e validação próprios.

### Validação e pendências

- CI #2167 no SHA `7c579db` passou lint, typechecks, testes API, RLS, build e benchmarks Knowledge. Essa aprovação é histórica e não valida commits posteriores.
- Vercel Preview do SHA `7c579db` ficou READY; isso não substitui testes funcionais autenticados nem abertura dos arquivos em leitores comuns.
- O workflow HTTP multi-tenant #1434 falhou em 17 de 19 testes com HTTP 500 genérico em endpoints de feedback/Chat IA. É uma investigação separada, não evidência de defeito nos renderizadores.
- A validação manual do CSV no Excel móvel e a abertura de XLSX/PDF em leitores desktop e móveis continuam pendentes.

### Ideia comercial anotada

A Central de Exportação do Reports pode oferecer formatos e configurações que aproveitam a inteligência editorial do AI Studio, mantendo uma experiência de exportação rápida dentro do próprio Reports.

Frase de posicionamento: **“Reports transforma seus dados em entregas claras; AI Studio cuida da produção e mantém seus arquivos organizados.”**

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


## Correções da conexão Reports → AI Studio — 08/12/2026

- Reports permanece responsável pela Central de Exportação e usa o organizationId ativo já resolvido pelo dashboard. As consultas de analytics e a criação do artefato não fazem uma segunda descoberta de membership nem presumem que o usuário tenha exatamente um workspace.
- O serviço de artefatos passou a aceitar offset com limite validado e retorna hasMore/nextOffset. A biblioteca do AI Studio carrega os arquivos em lotes de até 100, permitindo alcançar arquivos antigos sem ocultá-los após o primeiro lote.
- A área de arquivos do AI Studio ganhou pré-visualização para PDF, HTML, PNG e CSV. Formatos Office sem visualizador incorporado permanecem disponíveis para download com aviso explícito.
- A pré-visualização busca o conteúdo pela rota autenticada, revoga URLs temporárias ao fechar/trocar o arquivo e mantém o HTML em iframe sandbox.
- Teste de regressão cobre paginação com offset, limite de consulta e isolamento por organização.
- Não foi necessária migration: archived_at, is_archived, created_at e updated_at foram confirmados nos bancos TEST e PRIMARY. Nenhum dado foi alterado.
- Limitação: a prévia de CSV é textual; XLSX, DOCX e PPTX exigem aplicação compatível. A prévia PDF depende do leitor embutido do navegador.
- Pendência de validação real: concluir CI/Preview e testar exportação autenticada Reports → AI Studio, incluindo prévia, download, arquivamento, restauração e exclusão em workspace de teste.

## Encerramento da validação — 08/12/2026

**Fase 2: CONCLUÍDA E APROVADA.** O usuário confirmou a aprovação visual da interface e das funcionalidades diretamente no site, após a validação técnica do CI, dos testes HTTP multi-tenant e do Preview Vercel.

Cobertura confirmada:
- Exportações Reports CSV/PDF/XLSX conectadas ao serviço de artefatos AI Studio; o botão final é apresentado como “Exportar Excel”.
- Persistência central no AI Studio, com origem Reports, sem biblioteca paralela.
- Listagem paginada, preview autenticado de CSV, download, arquivamento, restauração e exclusão.
- Isolamento multi-tenant e resolução do workspace ativo.
- Navegação do módulo Arquivos no Drawer desktop e interface responsiva aprovada visualmente pelo usuário.
- Central de Exportação com formatos organizados em duas colunas.

O workflow HTTP reportou 19 testes aprovados, zero falhas e 2 ignorados por limitação temporária de taxa da Groq (HTTP 429). Os testes ignorados não invalidam os casos de ciclo de vida dos arquivos, que passaram.

A aprovação visual final foi dada pelo usuário em 08/12/2026. Não reabrir esta fase sem regressão ou novo requisito. A próxima etapa técnica é a Fase 3: robustez dos renderizadores PDF/XLSX/CSV.


## PowerPoint executivo do Reports — 08/12/2026

- A Central de Exportação passa a oferecer PPTX além de CSV, PDF e Excel.
- O botão Reports solicita o formato `pptx` pelo endpoint central `/api/ai/artifacts`, entrega o download imediato e mantém a persistência na biblioteca AI Studio com `source_module='reports'`.
- O renderer OOXML compartilhado detecta o contrato agregado do snapshot Reports (`section`, `indicator`, `count`, `percent`, `details`) e usa uma composição executiva independente do Chat IA: resumo executivo, período/filtros, métricas, distribuições de sentimento/canal/urgência, evolução diária quando disponível e metodologia/limitações.
- A apresentação Reports não usa narrativa conversacional, não depende do histórico do Chat IA, não executa nova análise e não inclui feedbacks individuais. A estrutura do Chat IA permanece editorial/conversacional.
- A infraestrutura técnica OOXML, identidade visual base, serviço de renderização e armazenamento permanecem compartilhados.
- O botão mantém estilo próprio, feedback de preparação e bloqueio durante outra exportação.
- Limites compartilhados do renderer PPTX: até 30 slides, 12 colunas e 200 linhas de referência; a prévia incorporada não é suportada, portanto o arquivo deve ser aberto em PowerPoint ou leitor compatível.
- Nenhuma migration Supabase ou nova função serverless foi adicionada nesta implementação.
- **Validação pendente:** CI completa no SHA final, Preview Vercel READY e teste funcional autenticado de geração/download/biblioteca; depois, inspeção visual e abertura real no PowerPoint/LibreOffice. Não declarar concluído antes desses critérios.
