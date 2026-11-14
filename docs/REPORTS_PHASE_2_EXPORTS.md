# Reports — Etapa 2: Exportações CSV e PDF

Status: ajuste adicional de compatibilidade CSV implementado na branch de teste; CI e Preview pendentes.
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
