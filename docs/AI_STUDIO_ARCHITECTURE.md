# AI Studio — arquitetura de produção de materiais

Status: integração do AI Studio no Chat IA e Reports está na `main`. Build de produção, preflight de funções e testes automatizados do serviço de artefatos passaram. A validação manual de abertura/legibilidade em leitores comuns ainda está pendente.
Branch de trabalho desta evolução: `test/vercel-multitenant`.

## Decisão de produto

AI Studio é um serviço interno, não uma página independente obrigatória e não um provedor de IA. Groq continua sendo o motor de inteligência central. Gemini não participa da produção de arquivos nem é dependência do AI Studio.

- Chat IA: interface conversacional; o botão `+` escolhe o formato da próxima entrega.
- Reports: visão analítica e ponto de entrada para exportar relatórios existentes.
- AI Studio: transforma conteúdo estruturado em artefatos, aplica identidade visual, renderiza formatos e cria versões.
- Biblioteca: catálogo compartilhado dos materiais gerados, acessível a partir de Reports e de links no Chat IA.

## Fluxo único

1. O chamador fornece conteúdo estruturado e autorizado (snapshot de Reports ou resultado de Chat IA).
2. AI Studio valida o contrato, escopo e dados disponíveis.
3. Um renderer determinístico cria o arquivo sem nova chamada de IA.
4. O arquivo é gravado em bucket privado, e os metadados/snapshot ficam em `public.ai_artifacts`.
5. Chat IA apresenta resumo e cartão de download; Reports lista o mesmo artefato e suas versões.
6. Nova análise cria uma nova versão/artefato; não sobrescreve silenciosamente um material histórico.

## Fundação de dados

Migration `20261127100000_ai_artifacts_library.sql`:
- tabela `public.ai_artifacts` com organization_id, formato, MIME, caminho, hash, tamanho, origem, conversation_id, snapshot e metadados.
- RLS habilitado e acesso SQL direto revogado de anon/authenticated. Operações devem passar por rotas autenticadas no backend, que verificam membership e tenant.
- bucket `ai-artifacts` privado, limite de 15 MiB e allowlist de MIME types.
- caminho de objeto deve sempre começar com o ID da organização.
- não colocar dados de autor/contato no snapshot.

A migration foi aplicada e a tabela verificada nos projetos Supabase de teste e principal. Os bytes dos arquivos não são públicos; downloads devem usar autorização do backend e URL assinada de curta duração ou streaming autenticado.

## Contratos e formatos

Formatos planejados:
- PDF: relatório paginado, com tabelas, gráficos e identidade ClarithmIA.
- XLSX: planilhas editáveis, abas e gráficos nativos quando adequados.
- PPTX: apresentações editáveis, slides, gráficos e narrativa executiva.
- DOCX: documentos editáveis.
- CSV: dados tabulares e interoperáveis.
- PNG: gráficos/infográficos renderizados.
- HTML: relatório visual interativo/printável.

Regras:
- Gráficos e métricas devem vir de dados reais do snapshot; não inventar valores.
- Amostra parcial precisa ser identificada claramente.
- Métricas indisponíveis (por exemplo NPS sem escala verificada) permanecem indisponíveis.
- CSV deve manter proteção contra formula injection e compatibilidade Excel PT-BR.
- XLSX deve armazenar texto como inline strings (nunca fórmulas executáveis) e gerar pacote Office Open XML válido.
- PDF deve identificar limites de paginação explicitamente; não pode truncar silenciosamente conteúdo.
- Exportações do mesmo relatório reutilizam o mesmo snapshot; exportar outro formato não cria uma nova análise.
- Cada regeneração com dados diferentes cria novo artefato e preserva o anterior.

## Integrações

### Chat IA
O botão `+` abre o seletor de formato (não upload de arquivo externo). A seleção é um estado explícito da próxima solicitação e aparece como chip removível. O envio inclui `requestedFormat`; a resposta textual continua no chat e o artefato aparece anexado à mensagem. O arquivo também é registrado na área de arquivos gerados do AI Studio.

### Reports
Os controles atuais CSV/PDF são preservados na Central de Exportação do Reports. Exportações futuras devem chamar o serviço compartilhado do AI Studio e salvar o artefato na área de arquivos gerados do AI Studio, sem duplicar renderizadores. Reports também permite exportar o snapshot analítico sem começar uma conversa.

### Arquivos gerados do AI Studio
A área de arquivos do AI Studio reúne artefatos produzidos pelo Chat IA e pela Central de Exportação do Reports. Deve permitir filtro por formato/origem/período, nome, resumo, tamanho, data, versão, preview quando suportado e download autenticado. Arquivar, restaurar e excluir também pertencem a esta área. Permissões sempre limitadas ao workspace.

## Fases de implementação

1. Fundação tenant-safe de tabela e bucket privado — concluída e verificada em ambos os projetos.
2. Serviço backend único: autenticação, membership, upload privado, metadados, listagem, download, arquivamento, limites, hash e testes cross-tenant.
3. Renderers determinísticos: CSV, XLSX e PDF implementados no backend. CSV usa BOM UTF-8, delimitador ;, escaping e proteção contra formula injection; XLSX usa pacote OOXML com inline strings; PDF tem limite explícito de 42 linhas e 6 colunas nesta primeira versão. Próximos: aprimorar paginação/gráficos e adicionar PPTX/DOCX/PNG/HTML.
4. Integração do seletor do botão +, chip de formato e cartão de arquivo na mensagem.
5. Biblioteca Reports, histórico/versões e exportação pelo mesmo serviço.
6. Testes de build, segurança, integridade dos arquivos e preview Vercel.

## Restrições operacionais

- Manter todas as rotas dentro de `api/index.ts` para preservar uma única função serverless (não ultrapassar o teto de 12).
- Nunca expor service role, tokens de storage ou URLs públicas permanentes.
- Não enviar feedback real para Gemini Free. AI Studio não chama Gemini.
- Não criar uploads de arquivos externos nesta funcionalidade.
- Alterações autorizadas diretamente na `main`; commits podem disparar deploy automático em Production. Confirmar o estado do deployment após mudanças.
- Antes de declarar pronto, testar build/typecheck, API, isolamento multi-tenant, download e arquivos abertos em leitores comuns. A API aceita JSON estruturado em POST /api/ai/artifacts?format=csv|xlsx|pdf e também preserva o upload binário autenticado legado.


## Implementação Etapa 4 — integração na main

- Chat IA envia `requestedFormat` somente quando o usuário seleciona CSV, XLSX ou PDF.
- Groq retorna em uma única resposta o texto conversacional e uma estrutura tabular validada (1–6 colunas, 1–42 linhas), sem nomes, contatos, URLs, texto bruto, citações ou identificadores de feedback.
- A API `/api/ai/artifacts` renderiza o documento e persiste no bucket privado; Chat IA apresenta o cartão de download na própria mensagem.
- Reports lista até 50 artefatos ativos do workspace, permite download autenticado e arquivamento lógico.
- A criação de arquivos é bloqueada para membros com papel viewer; o chat comum continua disponível conforme as permissões existentes.
- Formatos ainda sem renderizador (PPTX, DOCX, PNG e HTML) não aparecem no seletor. PDF nesta versão permanece limitado a 42 linhas e 6 colunas; não há paginação automática nem gráficos incorporados.


## Evolução de experiência e qualidade — 27/11/2026

- Respostas com arquivo solicitado devem manter uma análise conversacional completa como entrega primária; o arquivo é complementar.
- O prompt de exportação exige interpretação dos temas de feedback, impacto/urgência e ações recomendadas, sem inventar evidências nem expor autores, contatos, texto bruto ou citações.
- PDF recebeu hierarquia visual ClarithmIA, cabeçalho, faixas de tabela e rodapé. Limite atual continua explícito: até 42 linhas e 6 colunas, uma página; não há paginação automática nesta versão.
- Chat IA apresenta o texto gradualmente na interface (efeito de escrita por blocos após a resposta do provedor; não é streaming token-a-token do Groq).
- Respostas oferecem cópia manual e cópia automática habilitada por padrão, com controle para desativar.
- Avatar do usuário usa iniciais do workspace; avatar ClarithmIA usa acabamento circular metálico em cinza e branco frio.
- Balões, tipografia e espaçamento foram refinados para leitura conversacional, mantendo a paleta e identidade ClarithmIA.


## Correcoes de confiabilidade e PDF — 27/11/2026

- Corrigido separador ausente no prompt estruturado de exportacao, que podia interromper o build TypeScript.
- A resposta conversacional permanece como entrega principal. Quando o JSON tabular do modelo vier ausente ou invalido, o backend normaliza a estrutura de exportacao a partir dos feedbacks da amostra, sem descartar a resposta.
- O PDF agora suporta quebra de texto nas celulas e multipaginas, repete o cabecalho e numera paginas; removido o limite rigido de uma pagina/42 linhas.
- O avatar do workspace so e atualizado quando ha exatamente uma membership, alinhado com a validacao de workspace usada ao enviar mensagens; corrigida a separacao das iniciais por espacos.
- A interface mantem somente o botao manual de copiar na resposta. Nao ha copia automatica no codigo atual; o botao "Copia automatica" visivel no screenshot corresponde a um deployment anterior ainda servido no Preview.


## Correções dos renderers — 29/11/2026

- PDF passa a usar A4 retrato em todos os relatórios, inclusive quando há seis colunas. Colunas recebem larguras proporcionais ao tipo de informação; cabeçalhos e células quebram texto sem alternar automaticamente para paisagem.
- XLSX contém quatro abas: Painel executivo com indicadores, distribuições e gráficos nativos; Análise com a narrativa; Dados com todos os registros, filtros, cabeçalho congelado, quebra de texto, alturas calculadas por linha, larguras semânticas e bordas; Metodologia com escopo e limitações.
- As métricas do workbook são calculadas somente a partir dos dados estruturados recebidos. Quando uma coluna analítica não existe, sua distribuição não é inventada.
- A planilha mantém os dados brutos e a análise em abas separadas para não misturar interpretação com registros.
- Limitação: PDF usa Helvetica/WinAnsi; emojis são convertidos em alternativas textuais para preservar compatibilidade entre leitores. XLSX é o formato recomendado para explorar tabelas extensas.


## Confiabilidade analítica e apresentação XLSX — 04/12/2026

- Registros com origem `qa` só são classificados como QA sintético quando também possuem marcador textual explícito (sintético/synthetic/fixture/test record/registro de teste) em campo descritivo. A regra conservadora evita excluir fontes legítimas chamadas QA sem evidência de que sejam testes.
- Registros QA sintéticos permanecem na aba Dados e recebem uma coluna de classificação; são excluídos dos indicadores-chave, distribuições e gráficos de feedback legítimo.
- A metodologia informa a quantidade de feedbacks legítimos, a quantidade de QA excluída das métricas e esclarece que o volume exportado não comprova cobertura de 100% do workspace.
- Referências incompletas a IDs na narrativa são sinalizadas para validação na aba Dados; o renderer não inventa identificadores.
- O painel executivo solicita ajuste para uma página impressa. O zoom e a edição no Excel permanecem disponíveis; validar legibilidade em leitores reais antes de considerar o acabamento visual final.


## Validação de integração na main — 06/12/2026

- CI #2094 concluiu com sucesso: lint, typechecks, testes da API/Vercel, política e recuperação de senha, RLS, build e benchmarks TEST/PRIMARY/paridade.
- Testes de AI Studio cobrem persistência privada com SHA-256, renderização estruturada XLSX/PDF, detecção de arquivo alterado, sanitização de campos de identidade/contato, bloqueio cross-tenant antes do acesso ao Storage, bloqueio de viewer, MIME inválido e listagem por organização.
- Deployment Production do commit `aa59bb518ff88ec782db54bc90766467ee247783` ficou READY. O build registrou `Vercel function preflight passed: 1/12 API function`.
- Logs de runtime consultados no deployment não apresentaram erros `error` ou `fatal` na janela verificada.
- Ainda não foi feita uma validação manual autenticada ponta a ponta com download real e abertura dos arquivos em Excel/LibreOffice e leitores PDF. Não declarar essa etapa concluída apenas com os testes automatizados.
- Limitações atuais: formatos estruturados gerados pelo renderer são CSV, XLSX e PDF; PPTX, DOCX, PNG e HTML ainda não têm renderer estruturado. PDF/XLSX devem ser avaliados com arquivos representativos extensos e conteúdo multilíngue antes do acabamento final.


## Nova fase autorizada — qualidade editorial, visual e apresentação adaptativa — 07/12/2026

### Objetivo

Evoluir o AI Studio de um gerador de arquivos estruturados para um sistema de produção de materiais contextualizados e prontos para comunicação. A IA define o que comunicar e para quem; um modelo editorial estruturado organiza o conteúdo; renderizadores determinísticos produzem o arquivo; validadores verificam o resultado antes da entrega.

### Requisitos obrigatórios de conteúdo

- **Idioma:** identificar o idioma predominante do contexto e respeitar o idioma solicitado pelo usuário. Não misturar idiomas sem motivo. Rótulos, títulos, subtítulos, gráficos e metadados visíveis devem acompanhar o idioma escolhido.
- **Fidelidade:** não inventar números, percentuais, amostras, tendências, citações, classificações ou conclusões. Cada afirmação quantitativa deve ser rastreável aos dados/snapshot. Sinalizar amostras pequenas, parciais, limitações e incerteza.
- **Não repetição:** detectar duplicação de tópicos, conclusões, recomendações e parágrafos sem função. Não eliminar repetições legítimas que sejam necessárias para clareza ou referência.
- **Hierarquia editorial:** distinguir título, subtítulo, seção, semitítulo, parágrafo, lista, classificação, tabela e nota. Nenhum semitítulo deve ficar visualmente colado ao texto anterior ou seguinte.
- **Organização:** listas devem ter separação e recuo consistentes; classificações devem ser legíveis; blocos de texto devem ter largura e espaçamento adequados.
- **Privacidade:** preservar sanitização atual; não incluir nomes, contatos, dados pessoais, texto bruto ou identificadores de feedback sem autorização e necessidade explícitas.

### Requisitos obrigatórios de composição

- Quebra automática de linhas e palavras quando apropriado, sem texto cortado, sobreposto ou fora das margens.
- Espaçamento consistente entre títulos, subtítulos, parágrafos, listas, tabelas e gráficos.
- Evitar títulos órfãos no final de páginas, linhas isoladas, tabelas partidas de forma ilegível e páginas vazias ou quase vazias.
- Paginação automática, cabeçalhos/rodapés consistentes e numeração quando aplicável.
- Dimensionamento semântico de colunas, células, fontes, gráficos e imagens.
- Não truncar conteúdo silenciosamente. Se não for possível corrigir, bloquear a entrega ou informar claramente a limitação.
- Validar o arquivo renderizado, não apenas o texto de origem ou o código gerador.

### Adaptação por formato e dispositivo

- **HTML:** responsividade real para celular e computador; layout fluido, tipografia escalável, tabelas utilizáveis em telas estreitas e gráficos adaptáveis.
- **PDF:** páginas com dimensões fixas; otimizar tipografia, margens, escala e legibilidade em leitores móveis e desktop. Não prometer reflow responsivo.
- **PPTX:** slides com conteúdo proporcional, fontes legíveis, margens seguras e sem elementos fora do canvas; a experiência final também depende do aplicativo leitor.
- **XLSX:** larguras e alturas semânticas, wrap text, cabeçalhos congelados, filtros e organização de abas; considerar visualização em telas menores.
- **CSV:** preservar integridade tabular, cabeçalhos, codificação e compatibilidade. Não inserir rodapés ou linhas de branding que contaminem os dados.
- **DOCX/PNG:** quando implementados, aplicar regras específicas de paginação/legibilidade ou dimensões/resolução adequadas.

### Identidade ClarithmIA em todos os formatos

- Todo formato gerado deve manter uma menção discreta, correta e reconhecível a **ClarithmIA**.
- PDF/DOCX: rodapé e/ou capa/cabeçalho conforme o tipo de material.
- PPTX: identificação inicial e rodapé discreto nos slides, sem competir com o conteúdo.
- XLSX: identificação na primeira aba e/ou metadados/rodapé apropriado.
- HTML: cabeçalho ou rodapé discreto.
- PNG: assinatura discreta incorporada à composição.
- CSV: identificação em metadado compatível quando disponível; não adicionar linhas que prejudiquem a leitura/importação tabular.
- A identidade não deve ser tratada como propaganda nem comprometer o espaço útil.

### Personalização inteligente

O plano editorial deve considerar:
1. contexto e tipo de feedback;
2. público-alvo provável (diretoria, equipe, clientes, criadores, usuários etc.);
3. finalidade (informar, decidir, planejar, apresentar resultados);
4. idioma e tom;
5. profundidade e nível técnico;
6. sequência narrativa, seções, gráficos e perfil visual.

O público/finalidade não podem ser inferidos como fatos quando a evidência for insuficiente. O plano deve registrar confiança e permitir correção pelo usuário. A IA deve produzir um contrato estruturado validável (por exemplo: audience, purpose, language, tone, depth, sections, visualProfile, charts e evidenceRefs). O renderer não deve executar HTML/código arbitrário gerado pelo modelo.

### Núcleo compartilhado de qualidade

Criar uma camada comum de validação editorial e de evidências, seguida por validadores específicos de formato:
- validação de idioma e consistência de rótulos;
- detecção de duplicações semânticas;
- verificação de números e afirmações contra o snapshot;
- validação da hierarquia de títulos e blocos;
- detecção de overflow, clipping, sobreposição, quebras ruins e páginas órfãs;
- validação da presença da marca ClarithmIA;
- inspeção visual do artefato final em dimensões representativas de desktop e celular, quando o formato suportar;
- correção automática limitada e nova renderização; falhas persistentes devem impedir a entrega ou gerar aviso explícito.

### Plano de execução

1. **Mapeamento preciso do código e contratos atuais:** localizar prompts, schemas, serviço de artefatos, renderizadores, UI e testes. Preservar segurança multi-tenant e o fluxo atual.
2. **Núcleo editorial/qualidade:** especificar e implementar contrato estruturado, validações de conteúdo e regras comuns, sem alterar o banco se não houver necessidade.
3. **PDF/XLSX/CSV:** reforçar os renderizadores existentes, paginação, quebras, idioma, identidade, dados e legibilidade. Manter compatibilidade e não regressão.
4. **Personalização por público/finalidade:** adicionar planejamento adaptativo com confiança explícita e opção de correção manual.
5. **HTML responsivo:** implementar renderer estruturado e experiência móvel/desktop.
6. **PPTX e demais formatos:** adicionar renderizadores determinísticos próprios, reutilizando o núcleo de qualidade.
7. **Validação:** testes unitários, testes de contrato, casos multilíngues, dados extensos, textos longos, conteúdo repetitivo, amostras pequenas, dados contraditórios, renderização visual e abertura em leitores comuns.
8. **Liberação:** só considerar concluído após build/typecheck, testes, segurança/tenant isolation, integridade dos arquivos e validação visual. Registrar limitações residuais.

### Critérios mínimos de aceite

- Idioma correto e consistente em conteúdo e elementos visuais.
- Nenhum dado ou conclusão fabricada.
- Nenhuma repetição desnecessária conhecida após a etapa de qualidade.
- Títulos, subtítulos, classificações, tópicos e listas com hierarquia e espaçamento adequados.
- Nenhum texto/elemento cortado, sobreposto ou fora dos limites detectável pelo validador.
- Paginação e tabelas legíveis, sem quebras problemáticas conhecidas.
- HTML responsivo em viewport móvel e desktop; demais formatos otimizados conforme suas propriedades reais.
- Menção ClarithmIA presente em todos os formatos, sem corromper dados tabulares.
- Falhas não corrigíveis são sinalizadas; nunca declarar qualidade garantida apenas porque a geração terminou.

### Limitações a comunicar

- Não é tecnicamente possível garantir aparência absolutamente idêntica em todos os sistemas operacionais, fontes e leitores de arquivos.
- PDF e slides têm dimensões fixas; não oferecem o mesmo reflow responsivo de HTML.
- CSV é um formato de dados, não um documento visual; a apresentação depende do aplicativo que o abre.
- Formatos sem renderer estruturado permanecem indisponíveis até implementação e validação próprias.

### Ideias comerciais e posicionamento

- Posicionar o AI Studio como produção de materiais prontos para entendimento e decisão, não apenas exportação de dados.
- Diferencial: apresentações que se adaptam ao público, ao contexto e à finalidade, mantendo evidências rastreáveis.
- Possível mensagem: **“ClarithmIA — feedback transformado em conhecimento pronto para agir.”**
- Possível mensagem complementar: **“Não entregamos apenas relatórios. Entregamos clareza para decidir.”**

### Backlog de evolução

- [ ] Contrato editorial estruturado e validado.
- [ ] Validador de fidelidade de dados/evidências.
- [ ] Detecção de repetição semântica.
- [ ] Regras compartilhadas de hierarquia, espaçamento e composição.
- [ ] Verificação visual automatizada de clipping/overflow.
- [ ] Matriz de testes multilíngue e com textos longos.
- [ ] Personalização de público, finalidade, tom e profundidade.
- [ ] Revisão de PDF em leitores desktop e móveis.
- [ ] Revisão de XLSX em Excel/LibreOffice e leitores móveis.
- [ ] Renderer HTML responsivo.
- [ ] Renderers PPTX, DOCX e PNG.
- [ ] Branding ClarithmIA consistente em todos os formatos.


### Primeira alteração aplicada nesta fase — 07/12/2026

- Download CSV passa a incluir o prefixo `ClarithmIA - ` no nome do arquivo, preservando integralmente cabeçalhos, linhas e compatibilidade tabular.
- O teste do serviço de artefatos foi ampliado para verificar a identificação ClarithmIA no nome do CSV baixado.
- PDF e XLSX já possuem identificação ClarithmIA embutida nos seus renderizadores atuais; a revisão futura deverá verificar consistência de marca em todos os formatos.
- Alterações aplicadas na `main`: commits `e09bce8`, `bc6e4d2`, `3bde99e` e `387c9ef`.
- A validação automatizada desses commits ainda precisa ser confirmada. A consulta de execuções GitHub Actions associadas ao commit não retornou workflow de push; portanto, não declarar os novos testes aprovados sem execução verificável.


### Verificação e correções — continuação da fase — 07/12/2026

- A execução CI #2154 (`47868433738`) falhou no lint antes de typecheck/testes/build. A causa foi confirmada nos logs: comentário de código continha sequências `\\n` literais, fazendo o restante da função `contentDispositionFilename` ser interpretado como comentário; os parâmetros `title` e `extension` ficaram sem uso.
- Correção aplicada em `server/functions/ai-artifacts.ts` no commit `bed2d36`; a função agora usa linhas reais e mantém o prefixo ClarithmIA para CSV.
- Investigação dos renderizadores encontrou cortes silenciosos em células CSV/XLSX acima de 32.000 caracteres, narrativa PDF acima de 14.000 caracteres, títulos PDF limitados a duas linhas, células de tabelas Markdown limitadas a cinco linhas e cabeçalhos de evidências limitados a duas linhas.
- Correção aplicada em `server/lib/ai-artifact-renderers.ts` no commit `fd24bbc`: CSV/XLSX rejeitam células acima do limite em vez de truncar; PDF rejeita narrativa acima do limite em vez de cortar; títulos excessivamente longos são recusados com erro explícito; tabelas Markdown deixam de cortar silenciosamente suas linhas; cabeçalhos de evidência calculam altura dinâmica.
- Testes adicionados em `tests/api/ai-artifact-renderers.test.ts` no commit `c515a63`, cobrindo rejeição explícita de células acima do limite e preservação do final de narrativas/células PDF longas.
- A CI após a correção do helper ainda precisa ser observada. A nova alteração de renderizador/testes também precisa de execução verde antes de ser considerada validada.
- Próxima investigação direcionada: verificar paginação de linhas muito altas em tabelas PDF, wrap/overflow real em Excel/PDF e consistência da marca nos formatos atuais. A inspeção visual em leitores reais permanece pendente.


### Continuação na branch test/vercel-multitenant — 07/12/2026

- Trabalho retomado após sincronização da main; branch ativa confirmada.
- CI #2162 no merge commit passou lint e todos os typechecks, mas falhou em testes da API. Os testes do AI Studio revelaram: (a) o teste de preservação de narrativa PDF falhou porque `pdfText` e `wrapPdfText` ainda limitavam texto a 1.200 caracteres; (b) o teste de branding CSV tinha regex de extensão incorreta, apesar do header retornado estar correto. O mesmo job registrou 294 aprovados, 2 falhas e 3 ignorados.
- Correção `c6e6efe`: removido truncamento silencioso de texto PDF no encoder e no wrapper; parágrafos agora são escritos linha a linha com paginação entre páginas, preservando texto longo.
- Correção `2a4c701`: títulos longos agora quebram em múltiplas linhas; blocos de citação são paginados linha a linha; linhas de tabela Markdown acima da área útil são rejeitadas explicitamente, sem clipping silencioso.
- Correção `09eba2e`: regex do teste de Content-Disposition CSV corrigida para corresponder ao nome real `ClarithmIA - Resumo CSV.csv`.
- Correção `6c69c5d`: serialização de células CSV/XLSX agora trata valores cuja serialização JSON retorna undefined, sem acessar `length` de valor indefinido.
- Deploy Preview para `6c69c5d` foi iniciado e estava BUILDING na última consulta; não declarar deploy ou testes verdes até conclusão.
- O workflow de integração HTTP multi-tenant em deploy Preview falhou em testes reais de Chat IA/Groq: várias requisições retornaram HTTP 500 genérico da Vercel. A falha não foi atribuída aos renderizadores de arquivos; requer investigação separada no motor/API quando a fase de arquivos terminar, sem misturar causas.
- Próximas verificações da Fase 2: concluir CI e Preview da cabeça atual; revisar paginação de tabelas e cabeçalhos PDF; conferir branding XLSX/PDF e nome CSV; validar células de conteúdo extremo e limites; então iniciar validação de XLSX em leitores comuns.


### Responsabilidades entre Reports e AI Studio — decisão vigente — 07/12/2026

- Reports possui a Central de Exportação: interface, escolha de formato, escopo/snapshot, configurações, solicitação e download inicial.
- AI Studio possui o motor compartilhado de inteligência editorial, composição, renderização, validação, armazenamento e gestão posterior dos arquivos gerados.
- A área de arquivos gerados do AI Studio lista e gerencia também os artefatos originados no Reports (`source: 'reports'`). Não existe biblioteca/histórico paralelo do Reports para essas exportações.
- O Reports não deve assumir listagem, arquivamento, restauração ou exclusão dos artefatos; essas operações pertencem à área de arquivos do AI Studio.

### Correção de arquitetura — propriedade da Central de Exportação e destino dos arquivos — 07/12/2026

Esta decisão substitui qualquer interpretação anterior que atribua a biblioteca/gestão de arquivos ao Reports:

- **Reports é proprietário da Central de Exportação**: interface, escolha de formato, escopo/snapshot, configurações e solicitação de exportação.
- **AI Studio é o motor compartilhado de produção**: inteligência editorial, composição, renderizadores e validação dos arquivos.
- **O módulo AI Studio é o destino de armazenamento e gestão dos arquivos gerados**, inclusive os originados no exportador do Reports. Todo arquivo exportado pelo Reports deve ser persistido como artefato do AI Studio e aparecer na área de arquivos gerados do AI Studio, junto aos materiais criados pelos demais fluxos.
- A partir dessa área do AI Studio, o usuário deve poder baixar novamente, arquivar, restaurar e excluir o arquivo, conforme permissões e isolamento do workspace.
- O Reports continua sendo o ponto de entrada e entrega imediata da exportação, mas não mantém uma biblioteca/histórico independente para esses arquivos.
- A origem do artefato deve continuar identificável como Reports (por exemplo, `source: 'reports'`), sem duplicar o arquivo nem criar um segundo registro independente para uma suposta biblioteca Reports.
- Portanto, a interface de exportação Reports e a área de arquivos AI Studio são experiências distintas, mas conectadas pelo mesmo fluxo de artefatos: Reports solicita; AI Studio produz e armazena; Reports entrega o resultado e AI Studio mantém sua gestão posterior.
- O roadmap anterior denominado “Reports File Library & Delivery” não representa a decisão do usuário e não deve orientar a implementação de uma biblioteca própria do Reports. Paginação, busca e gestão da biblioteca AI Studio devem ser tratadas na área de arquivos do AI Studio, se necessárias.

Fluxo de referência: **Reports Export Center → AI Studio renderer/artifact service → AI Studio generated-files area → download imediato no Reports e gestão posterior no AI Studio**.


### Fase 3 — reforço dos renderizadores PDF/XLSX/CSV — 08/12/2026

- Revisão direcionada identificou dois riscos de apresentação silenciosamente degradada: altura das linhas XLSX era limitada a 180 pontos mesmo quando o texto quebrado exigia mais espaço; tabelas Markdown no PDF podiam continuar em nova página sem repetir o cabeçalho.
- Correção aplicada em `server/lib/ai-artifact-renderers.ts` (commit `7a3bc10`): linhas XLSX agora usam altura calculada sem teto artificial de 180 pontos e recusam explicitamente conteúdos que excedam o limite legível de 400 pontos; títulos de seção PDF cuja altura mais o espaço mínimo de conteúdo não cabem em uma página são recusados explicitamente; tabelas Markdown PDF repetem o cabeçalho ao continuar em outra página e rejeitam combinações de cabeçalho/linha impossíveis.
- Testes de regressão adicionados em `tests/api/ai-artifact-renderers.test.ts` para repetição de cabeçalhos em tabelas PDF e para altura/limite de linhas XLSX. O primeiro commit dos testes continha escapes incorretos de newline e expressão regular; corrigido no commit `e2c1174`.
- Estado da branch após as alterações: validar a cabeça `e2c1174`; o deployment Vercel observado durante esta execução ainda estava BUILDING para o commit anterior `e1c7897`. Não há execução GitHub Actions associada aos commits de correção consultados. Portanto, as mudanças estão registradas, mas CI e Preview ainda não estão aprovados.
- CSV continua com BOM UTF-8, delimitador configurável (padrão ;), CRLF, escaping e neutralização de fórmulas; células acima de 32.000 caracteres são recusadas. XLSX mantém texto como inline strings, filtros, wrap text e alturas calculadas; células acima de 32.000 caracteres são recusadas. PDF mantém paginação A4, cabeçalhos/rodapés e limites explícitos para linhas que não cabem em uma página.
- Limitações que permanecem: PDF usa Helvetica/WinAnsi e converte caracteres não suportados; a legibilidade visual final precisa ser conferida em leitores reais. CSV é tabular e sua apresentação depende do aplicativo. XLSX pode ter comportamento visual ligeiramente diferente entre Excel, LibreOffice e leitores móveis.
- Próximos critérios de liberação: CI verde na cabeça final, Preview READY, testes de integridade/segurança e inspeção de arquivos representativos no Excel/LibreOffice e leitor PDF. Até essa validação, Fase 3 permanece em validação, não concluída.


### Encerramento da Fase 2 — arquivos AI Studio e integração Reports — 08/12/2026

**Status: CONCLUÍDA E APROVADA pelo usuário (implementação, CI, Preview, interface e funcionalidades no site).**

- A integração Reports → AI Studio foi validada ponta a ponta: criação de CSV/XLSX, identificação da origem Reports, persistência na biblioteca central, listagem, download, arquivamento, restauração e exclusão; a pré-visualização autenticada de CSV também foi validada.
- Paginação da biblioteca, isolamento por organização e resolução do workspace ativo foram cobertos pelos testes HTTP multi-tenant.
- CI principal e workflow HTTP multi-tenant foram aprovados na cabeça validada. Os testes HTTP reportaram 19 aprovados, zero falhas e 2 ignorados por limitação de taxa da Groq (HTTP 429); os casos ignorados não são falhas da gestão de arquivos.
- O Preview Vercel ficou READY. O usuário confirmou expressamente que a interface e as funcionalidades da fase foram aprovadas visualmente no site, em desktop e mobile.
- Refinamento final de interface: arquivos AI Studio incluído no Drawer desktop; biblioteca alinhada visualmente ao Dashboard/Reports e responsiva; Central de Exportação Reports em duas colunas; rótulo final do botão “Exportar Excel”.
- Última alteração de rótulo registrada no commit `94ce9de`, na branch `test/vercel-multitenant`.
- Não houve alteração em `main` nem necessidade de migration ou alteração de dados Supabase nesta etapa.

**Critério de encerramento:** todos os critérios de implementação, testes automatizados, deploy e validação visual pelo usuário foram satisfeitos. Não repetir auditorias da Fase 2, salvo regressão ou novo requisito.

**Próxima etapa:** prosseguir com a Fase 3 (robustez dos renderizadores PDF/XLSX/CSV), mantendo as limitações de compatibilidade de leitores documentadas acima.

## Fase 3 — robustez dos renderizadores e perfis editoriais — 08/12/2026

### Contrato compartilhado e perfis por origem

- Os renderizadores determinísticos continuam compartilhados; cada origem mantém finalidade e composição próprias.
- sourceModule aceita chat ou reports. O perfil Chat contextualiza a resposta e suas evidências; Reports mantém o painel de indicadores agregados.
- A API persiste nos metadados do artefato o perfil editorial, a localidade, a finalidade do conteúdo e a versão do renderer. O snapshot permanece sujeito à sanitização existente.
- Chat IA e Reports passam explicitamente a localidade da interface (pt-BR ou en-US) para a criação do artefato.
- Motor IA permanece parte do fluxo que alimenta Chat IA/Reports, não uma biblioteca de arquivos ou perfil editorial autônomo.

### CSV interoperável

- UTF-8 com BOM, CRLF, escape de aspas/delimitadores/quebras de linha e proteção contra formula injection.
- Vírgula é o delimitador padrão interoperável. Delimitadores regionais (; e tabulação) continuam disponíveis explicitamente para fluxos que priorizam Excel local.
- Campos reconhecidos como datas ISO 8601 com timezone são normalizados para UTC ISO 8601. Valores sem formato inequívoco são preservados.
- CSV continua estritamente tabular: não adiciona branding, rodapés ou linhas de metadados que contaminem BI/ETL. A origem ClarithmIA fica no nome do arquivo e nos metadados da biblioteca.

### XLSX

- Mantidas as quatro abas, com identidade adaptada: Reports usa Painel executivo / Análise / Dados / Metodologia; Chat usa Síntese / Resposta e evidências / Dados de suporte / Metodologia.
- Gridlines ocultas, tabela de dados neutra sem listras decorativas e formatação condicional aplicada somente à coluna de sentimento (positivo, neutro, negativo e misto).
- Permanecem cabeçalhos, filtros, congelamento de linhas, wrap text, larguras/alturas semânticas, gráficos nativos e separação entre narrativa e dados.
- A condicional não altera dados nem a organização da tabela. Cores existentes de títulos/cabeçalhos são preservadas.

### Limites e validação

- A exportação Reports segue analítica e agregada; não passa a expor feedbacks individuais que não fazem parte do snapshot autorizado.
- Chat mantém os registros/evidências disponíveis e a narrativa contextual, sem forçar dados brutos desnecessários.
- Nenhuma migration ou alteração de banco é necessária para esses campos; os metadados ficam no registro existente do artefato.
- A fase ainda exige execução de testes no SHA final, CI, preflight de Vercel (limite de 12 funções) e inspeção dos arquivos em leitores reais. Não declarar validação final antes desses passos.


## Evolução do Chat IA — solicitação natural de arquivos (2026-12-08)

- O botão `+` permanece como atalho opcional; não é mais requisito para gerar arquivo.
- Pedidos explícitos de relatório, apresentação, documento ou arquivo sem formato definido selecionam PDF por padrão.
- Pedidos com formato explícito selecionam CSV, XLSX ou PDF. DOCX e PPTX permanecem indisponíveis até existirem renderizadores e validação próprios.
- A detecção é conservadora: mencionar “Excel” ou “PDF” em uma pergunta informativa não deve, isoladamente, iniciar exportação.
- O histórico recente da conversa é enviado ao backend para resolver referências como “transforme isso em apresentação”. O histórico é limitado e usado como contexto transitório, sem persistência adicional.
- O artefato gerado pelo Chat IA é persistido em `ai_artifacts` com `source_module='chat'`, na mesma biblioteca central usada pelo Reports.
- A geração usa a amostra tenant-scoped de feedbacks e mantém escopo, contagem e limitações explícitos.
- O Armazém de Conhecimento agora também é serializado no prompt de relatórios: trechos licenciados podem sustentar evidência externa; metadados sem trecho são apenas referências e nunca podem ser apresentados como achados do artigo ou opiniões do workspace.
- Groq recebe uma tentativa adicional limitada após HTTP 429 quando o cabeçalho Retry-After e o prazo de execução permitem. Falhas 429/5xx passam a exibir mensagens específicas em português.
- Esta evolução não altera o número de funções Vercel nem exige nova migration Supabase.
- A validação de build e testes automatizados deste commit ainda deve ser confirmada antes de declarar a etapa concluída.


## PowerPoint nativo no AI Studio

- O formato PPTX possui renderer OOXML próprio em `server/lib/ai-pptx-renderer.ts`, sem serviço externo pago.
- O Chat IA reconhece pedidos de apresentação/slides/PowerPoint como PPTX; CSV, XLSX e PDF continuam com seus fluxos existentes.
- O pacote é salvo pelo endpoint e biblioteca centrais `ai_artifacts`, com `source_module='chat'`, respeitando workspace/organização, permissões e ciclo de arquivamento já existente.
- A apresentação widescreen utiliza tema ClarithmIA, capa, seções narrativas editáveis, dados de referência e escopo/limitações. O conteúdo de slides deriva do documento estruturado e das evidências fornecidas.
- Limites explícitos: até 30 slides, 12 colunas e 200 registros de referência; conteúdo acima dos limites deve ser reduzido antes da exportação.
- A pré-visualização incorporada de PPTX não é oferecida pela biblioteca; o arquivo deve ser baixado e aberto em PowerPoint ou leitor compatível.
- Testes estruturais verificam ZIP/OOXML, conteúdo editável, escape XML e limites de tamanho. A validação final no Microsoft PowerPoint/LibreOffice e o CI devem ser confirmados antes da liberação da fase.


## Decisão de arquitetura — Reports Export é uma ramificação do AI Studio — 08/12/2026

O exportador de dados do Reports é uma ramificação funcional do AI Studio, não um sistema independente. A Central de Exportação continua sendo uma experiência própria dentro do Reports, mas seus formatos, opções e capacidades de produção devem evoluir em conjunto com o AI Studio sempre que a alteração for aplicável aos dois fluxos.

### Regras de evolução compartilhada

- **Formatos:** quando um formato for adicionado ao AI Studio e fizer sentido para exportação de dados/relatórios, avaliar e implementar também sua disponibilidade na Central de Exportação do Reports. A lista de formatos não deve divergir por esquecimento.
- **PowerPoint (PPTX):** o renderer PPTX já foi implementado para o fluxo do Chat IA, mas ainda falta integrar a opção PowerPoint ao exportador do Reports. Registrar como pendência explícita de implementação; não considerar a entrega PPTX concluída para o produto inteiro enquanto Reports não oferecer essa opção.
- **Opções e capacidades:** melhorias de renderização, identidade visual, validação, limites, idioma, acessibilidade/legibilidade e compatibilidade de arquivos devem ser avaliadas para Chat IA e Reports. Aplicar o mesmo núcleo compartilhado quando possível, preservando perfis editoriais e contratos específicos de cada origem.
- **Diferenças justificadas:** Reports pode oferecer configurações próprias do snapshot analítico, enquanto Chat IA pode oferecer opções próprias do contexto conversacional. Uma diferença de interface ou capacidade deve ser intencional, documentada e informada ao usuário quando for relevante — nunca surgir por omissão.
- **Persistência:** os arquivos exportados pelo Reports continuam sendo produzidos pelo serviço central do AI Studio e salvos na biblioteca central, identificados com `source_module='reports'`. A Central de Exportação permanece responsável pela escolha e entrega imediata; a biblioteca AI Studio permanece responsável pela gestão posterior.
- **Planejamento e revisão:** toda nova opção de formato ou capacidade adicionada ao AI Studio deve incluir uma verificação explícita de impacto no exportador Reports e vice-versa. Atualizar esta documentação e o roadmap conjunto no mesmo ciclo da implementação.

### Separação obrigatória de propósito — PowerPoint Chat IA x Reports

- **Chat IA:** apresentações editoriais criadas a partir de pedidos conversacionais, textos, análises, conhecimento e evidências contextualizadas pela conversa. A narrativa e a seleção de conteúdo pertencem ao fluxo conversacional.
- **Reports:** apresentações executivas criadas exclusivamente a partir do snapshot analítico já carregado no Reports. Devem priorizar período/filtros, indicadores, distribuições, tendências e leitura executiva dos dados agregados. Não dependem de prompt ou histórico do Chat IA, não executam nova análise e não devem incluir feedbacks individuais que não estejam no snapshot.
- **Infraestrutura compartilhada:** os dois fluxos podem reutilizar o renderer OOXML, identidade visual base, validações, limites e serviço central de persistência/download.
- **Composição independente:** o perfil Reports deve ter pipeline de composição e estrutura narrativa próprios. Não é permitido tratar o PPTX do Reports como wrapper, cópia ou simples reaproveitamento do conteúdo gerado pelo Chat IA.
- **Entrega e biblioteca:** o botão fica na Central de Exportação do Reports; o arquivo é baixado imediatamente e salvo na biblioteca central AI Studio com `source_module='reports'`.

### Pendência registrada

- [x] Adicionar PowerPoint (PPTX) como opção na Central de Exportação do Reports, integrando o snapshot analítico ao renderer/serviço compartilhado do AI Studio, persistindo o arquivo com origem Reports e mantendo o fluxo de download imediato e gestão posterior na biblioteca AI Studio. Implementação na branch `test/vercel-multitenant`; aguarda CI/Preview e validação funcional/visual.

**Princípio:** Reports é uma ramificação de exportação do AI Studio. As interfaces podem ser distintas e os perfis de conteúdo podem variar, mas formatos e capacidades compartilháveis devem permanecer alinhados.
