# Reports — Etapa 2: Exportações CSV e PDF

Status: implementação concluída na branch de teste; validação CI/Preview pendente  
Branch autorizada: `test/vercel-multitenant`  
Branch `main`: fora do escopo

## Objetivo

Habilitar exportações CSV e PDF do relatório atualmente exibido, preservando exatamente o período, os filtros e os dados efetivamente retornados pela API Reports.

## Diretrizes registradas no início da etapa

- Exportar somente dados reais presentes no estado carregado do Reports; nunca gerar métricas demonstrativas.
- O arquivo deve refletir o mesmo período e os mesmos filtros da tela, sem uma segunda consulta que possa produzir um snapshot diferente.
- Manter os estados de NPS e resolução como indisponíveis enquanto as respectivas fontes e regras de cálculo não forem verificadas.
- Manter a identidade visual existente do Reports e oferecer conteúdo em português e inglês.
- Não incluir tokens, chaves, IDs internos de autenticação ou dados de outra organização.
- Não usar service_role nem criar endpoint privilegiado para exportação.
- CSV deve tratar corretamente separadores, aspas, quebras de linha, Unicode e conteúdo iniciado por caracteres interpretáveis como fórmulas em planilhas.
- PDF deve ter hierarquia legível, metadados do período/filtros, tabelas e estados vazios explícitos, com paginação e impressão adequadas.
- Exportações não devem ampliar o escopo de acesso: a autorização continua sendo a da sessão e do tenant já validado pelo Reports.

## Auditoria inicial do estado atual

### Dados disponíveis

A interface consome `ReportsData` de `src/lib/reports.ts`, com:
- período e timezone;
- filtros source, channel, sentiment e category;
- KPIs de volume, urgência alta e crítica;
- distribuição de sentimento;
- distribuição por canal;
- distribuição por urgência;
- tendência diária;
- disponibilidade explícita de NPS e resolução.

A RPC `public.reports_analytics` retorna essas agregações com `SECURITY INVOKER`, valida `auth.uid()` e membership da organização, e consulta feedback sob RLS.

### Interface atual

`src/components/ReportsView.tsx` contém os botões CSV e PDF, mas ambos estão desabilitados. A mensagem informa que exportações serão habilitadas nesta etapa. Os dados carregados já ficam disponíveis no estado React, o que permite gerar os arquivos a partir do mesmo snapshot visível.

### Dependências

O `package.json` atual não declara biblioteca dedicada de PDF. CSV pode ser gerado com APIs nativas do navegador. A implementação PDF deve escolher conscientemente entre uma solução de impressão com folha de estilos dedicada e uma biblioteca geradora de PDF; qualquer dependência nova deve ser justificada pelo resultado visual, acessibilidade e impacto no bundle.

### Lacunas e riscos a validar antes de implementar

1. Confirmar como os filtros são apresentados/selecionados na UI e garantir que os metadados exportados representem o estado real.
2. Definir formato CSV estável, com cabeçalhos claros e seções coerentes para KPIs, sentimento, canais, urgência e série temporal.
3. Definir layout PDF responsivo para A4, quebras de página, cabeçalho/rodapé e estados sem dados.
4. Garantir sanitização contra CSV/formula injection sem alterar os valores exibidos na aplicação.
5. Testar caracteres acentuados, aspas, vírgulas, quebras de linha, percentuais nulos e zero registros.
6. Testar falhas de geração, múltiplos cliques, nome de arquivo e compatibilidade desktop/mobile.
7. Confirmar que a exportação não usa dados antigos durante troca de período ou carregamento.

## Critérios de aceite

- CSV baixa arquivo válido e legível em planilhas, com os dados reais e metadados do snapshot atual.
- PDF gera documento paginado, legível e fiel aos dados e à identidade visual do Reports.
- Ambos funcionam em PT-BR e EN.
- Períodos sem feedback continuam exportáveis e mostram estado vazio honesto; percentuais nulos não viram zero fictício.
- NPS e resolução permanecem explicitamente indisponíveis, não calculados por aproximação.
- Nenhum dado é buscado com service_role ou fora do tenant autenticado.
- Testes unitários cobrem serialização, escaping, formula injection, valores vazios e conteúdo multilíngue.
- CI, Preview e verificações de regressão passam antes de considerar a etapa concluída.

## Sequência de execução

1. Auditoria concluída: contrato dos dados, UI atual, dependências e segurança.
2. Implementar gerador CSV e testes isolados.
3. Implementar PDF e estilos de impressão ou geração dedicada.
4. Integrar botões, estados de carregamento/erro/sucesso e nomes dos arquivos.
5. Atualizar documentação no meio da implementação com decisões e evidências.
6. Rodar lint, typechecks, testes, build, Preview e regressões multitenant.
7. Validar downloads reais no Preview antes de encerrar a etapa.

## Fora do escopo

- Alterar RPC, schema ou migrations dos bancos.
- Habilitar NPS ou taxa de resolução sem dados e regras verificadas.
- Exportar dados brutos de feedback que não fazem parte do contrato atual da API.
- Alterar a branch `main`.


## Implementação — 14/11/2026

- CSV implementado sem dependência externa, com BOM UTF-8, escaping RFC-style de aspas/separadores e neutralização de células iniciadas por caracteres de fórmula.
- PDF implementado como documento HTML A4 com folha de impressão do navegador; o usuário escolhe “Salvar como PDF” no diálogo de impressão. Não foi adicionada dependência pesada ao bundle.
- Os dois formatos usam o snapshot `ReportsData` já carregado, sem nova chamada de API.
- Incluídos filtros, período, timezone, KPIs, sentimento, canais, urgência e tendência. NPS/resolução são rotulados como indisponíveis.
- Botões ficam desabilitados enquanto dados não estão carregados ou durante exportação; o fluxo informa sucesso, bloqueio de pop-up ou erro.
- Testes adicionados para escaping, fórmula maliciosa, percentuais nulos, dados vazios/idioma e escaping HTML do PDF.

Validação automatizada pendente após publicação deste commit. A geração PDF depende do diálogo de impressão do navegador e foi escolhida deliberadamente para evitar dependência externa e crescimento do bundle.
