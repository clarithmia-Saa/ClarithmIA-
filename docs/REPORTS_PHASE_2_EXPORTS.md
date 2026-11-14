# Reports — Etapa 2: Exportações CSV e PDF

Status: correção de usabilidade/compatibilidade implementada na branch de teste; CI e Preview pendentes.
Branch autorizada: `test/vercel-multitenant`
Branch `main`: fora do escopo.

## Feedback de uso real

- Os dois botões acionam corretamente seus fluxos.
- A janela do PDF abre, mas o documento fica grande demais para leitura em celular.
- O CSV baixa, porém a estrutura e alguns valores não ficam claros em leitores e aplicativos de planilha, incluindo Excel.

## Correções aplicadas

### CSV

- Corrigidos BOM UTF-8 e finais de linha CRLF: os escapes agora são caracteres reais, não texto literal.
- Corrigida a expressão de proteção contra injeção de fórmulas em planilhas.
- Substituído o formato de blocos com cabeçalhos repetidos e linhas vazias por uma tabela retangular única, com cinco colunas estáveis: seção, indicador, quantidade, percentual e valor.
- Removida a duplicação de data na tendência.
- Percentuais agora incluem o símbolo `%`; valores nulos continuam vazios, sem virar zero.
- PT-BR usa ponto e vírgula como delimitador, adequado à configuração regional comum do Excel no Brasil; EN-US mantém vírgula.
- Mantidos BOM UTF-8, aspas escapadas e neutralização de entradas interpretáveis como fórmulas.

### PDF / impressão

- Documento passa a ter largura fluida e margens menores em telas pequenas, cartões adaptáveis e tabelas com rolagem horizontal quando necessário.
- A folha A4 e o layout de impressão continuam definidos separadamente em `@media print` e `@page`.

## Segurança e escopo

As duas exportações continuam usando somente o snapshot Reports já carregado e autorizado pela sessão/tenant. Nenhuma consulta adicional, service_role, migration ou alteração de banco foi introduzida. NPS e resolução permanecem indisponíveis.

## Validação

Testes adicionados para BOM/CRLF reais, tabela CSV com número uniforme de colunas, delimitadores PT-BR/EN-US, percentuais, valores nulos, formula injection e responsividade mobile/A4. A validação CI/Preview deve ser executada para o novo SHA antes de encerrar a etapa.
