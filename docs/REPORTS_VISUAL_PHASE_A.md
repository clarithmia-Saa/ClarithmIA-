# Reports — Etapa visual A: gradiente escurecido e embaçado

Status: implementação visual publicada na branch de teste; validação CI/Preview pendente.
Branch: `test/vercel-multitenant`
Base: `77d71d1939aed54f7f657f416549b994dc67126f`

## Direção aprovada para esta comparação

A referência enviada mostra um gradiente azul-petróleo/azul profundo no topo, desfocado, escurecido progressivamente até quase preto na base. A intenção não é trocar o produto para um dark mode brilhante, nem introduzir um fundo azul saturado. O efeito deve ser atmosférico, discreto e de baixo contraste.

## Implementação

- Fundo com gradientes radiais azul profundo e azul-petróleo, blur e escurecimento progressivo.
- Efeito aplicado exclusivamente ao contêiner `.reports-view`, sem alterar o fundo global do Dashboard nem outras telas.
- Cards e painéis de Reports passam a usar superfícies translúcidas escuras, blur sutil, bordas metálicas discretas e cantos mais suaves.
- Filtros de período recebem o mesmo tratamento de superfície.
- Ajustes específicos para telas pequenas.
- PDF, CSV, consultas, componentes de dados e lógica de exportação não foram alterados.

## Critério de comparação

A versão Preview do Reports deve ser avaliada isoladamente primeiro. Depois, comparar com o Dashboard para decidir se o mesmo tratamento atmosférico deve ser aplicado a ele. Não propagar esta mudança globalmente antes dessa comparação.

## Integridade

Nenhuma migration ou alteração Supabase. Nenhuma mudança na branch `main`.
