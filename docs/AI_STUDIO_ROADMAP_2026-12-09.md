# AI Studio — roadmap e ponto de continuidade

**Atualizado:** 09/12/2026  
**Branch:** `test/vercel-multitenant`  
**HEAD verificado:** `862a2ad1bd6d233d7c61a22ad3b2244f53b3fac0`

## Resumo executivo

O núcleo de geração e gestão de artefatos do AI Studio está implementado. A Fase 2 (biblioteca central e integração Reports) foi aprovada pelo usuário. Os renderizadores CSV, XLSX, PDF e PPTX existem; PPTX está implementado no Chat IA e sua opção foi adicionada à Central de Exportação Reports. A validação final visual/interoperabilidade dos arquivos em leitores reais ainda deve ser fechada.

A cabeça atual da branch passou nos três workflows GitHub Actions: AI Engine Regression, Preview multi-tenant HTTP tests e CI validation. O Preview desse SHA foi registrado como READY. **Isso não comprova chamada real ao Google Gemini:** os testes do AI Engine usam mocks e os testes HTTP validam autenticação/isolamento, não a integração real com o provedor.

**Ponto em que paramos:** validações automatizadas verdes; faltam inspeção visual dos artefatos em leitores reais e um smoke test autenticado real do Gemini no Preview. Esta atualização é apenas documental.

## O que foi feito

### Fundação AI Studio e biblioteca — concluído
- AI Studio é serviço interno compartilhado de composição, renderização, validação, persistência e gestão de arquivos; não é um provedor de IA.
- Biblioteca central em `ai_artifacts`, isolada por organização/workspace, com listar, baixar, arquivar, restaurar e excluir.
- Reports é dono da Central de Exportação; AI Studio é dono do motor e da biblioteca. Reports solicita e entrega o arquivo; AI Studio mantém a gestão posterior.
- Arquivos Reports mantêm origem `reports`; não existe biblioteca Reports duplicada.
- Fase 2 foi aprovada pelo usuário em 08/12/2026 após validação de CSV/XLSX, biblioteca, download e ciclo de arquivamento.

### Chat IA e geração de arquivos — implementado
- Relatório/documento sem formato explícito: PDF padrão.
- Apresentação/slides/PowerPoint: PPTX.
- CSV, XLSX e PDF usam renderizadores próprios.
- Histórico recente da conversa é contexto transitório para resolver referências; não equivale a histórico persistente de conversas no servidor.
- Artefatos Chat IA e Reports usam a biblioteca central, identificados por `source_module`.
- Detecção conservadora evita exportação acidental em perguntas informativas.

### Renderizadores — implementados
- CSV: UTF-8 BOM, CRLF, escaping, proteção contra formula injection e delimitador configurável.
- XLSX: OOXML, abas semânticas, filtros, congelamento, wrap text, gráficos e formatação de sentimento, com limites explícitos.
- PDF: paginação, cabeçalhos/rodapés, repetição de cabeçalho de tabelas e rejeição explícita de conteúdo que não cabe.
- PPTX: renderer OOXML próprio em `server/lib/ai-pptx-renderer.ts`, sem serviço externo pago; slides editáveis com tema ClarithmIA.
- Limitação: biblioteca não oferece preview incorporado de PPTX; é necessário baixar e abrir em PowerPoint ou leitor compatível.

### Gemini no Chat IA — código e testes automatizados
- Gemini é o único provedor habilitado em runtime nesta branch; sem fallback de produção para Groq.
- Groq permanece apenas em testes legados isolados, condicionado a ambiente de teste.
- Modelo padrão no código atual: `gemini-3.5-flash-lite`; `GEMINI_MODEL` pode sobrescrever. Referências antigas a `gemini-2.5-flash` estão desatualizadas.
- Credenciais ficam apenas no ambiente server-side.
- Implementados redaction de dados de contato, limites de contexto/tokens, deadline e tratamento de erros/retries.
- Commit `862a2ad` corrigiu fixtures antigas que não fixavam `AI_PROVIDER_ORDER=gemini`.
- No HEAD atual, os três workflows GitHub Actions terminaram com sucesso (AI regression, HTTP multi-tenant Preview e CI geral).

## Pendências — ponto exato de retomada

### P1 — validação dos arquivos
- [ ] Gerar arquivos representativos por Chat IA e Reports em CSV, XLSX, PDF e PPTX.
- [ ] Abrir XLSX em Excel e LibreOffice; conferir gráficos, wrap, alturas, filtros e legibilidade.
- [ ] Abrir PPTX em PowerPoint e LibreOffice; conferir fontes, gráficos, alinhamento, overflow e editabilidade.
- [ ] Abrir PDFs em leitores reais; conferir paginação, caracteres multilíngues, tabelas e cabeçalhos.
- [ ] Confirmar que PPTX Reports usa composição analítica própria, baseada somente no snapshot Reports.
- [ ] Confirmar persistência do PPTX Reports na biblioteca AI Studio com origem `reports`, download imediato e gestão posterior.

### P1 — smoke test real Gemini (trilha Chat IA)
- [ ] Fazer uma chamada real autenticada ao Gemini no Preview com conta/dados de teste.
- [ ] Confirmar resposta válida, modelo retornado e ausência de timeout/erro HTTP.
- [ ] Inspecionar logs sem expor prompts sensíveis, tokens ou API key.
- [ ] Se não houver credencial de teste disponível, registrar bloqueio; não habilitar billing pago.
- [ ] Não tratar testes mockados como prova de disponibilidade do Google.

### P2 — evolução futura, não bloqueante para o núcleo
- [ ] Preview seguro de PPTX na biblioteca, se houver solução gratuita e confiável; manter aviso até lá.
- [ ] Histórico conversacional persistente e verdadeiro multi-turn, com retenção/privacidade definidas.
- [ ] Streaming real de tokens; o efeito de digitação atual é apenas apresentação visual.
- [ ] Seletor de workspace para contas com múltiplas associações; hoje fluxos contextuais falham de forma segura quando há mais de uma associação.
- [ ] Processamento assíncrono/batch, cache/deduplicação, orçamento de uso, retenção e propagação de exclusão.
- [ ] Evoluir análise heurística na ingestão; não prometer que todo feedback recém-importado já recebeu análise LLM.
- [ ] Antes de produção, revisar termos Google sobre uso/retensão de dados, treinamento, DPA, regiões, LGPD/GDPR e preço.

## Restrições permanentes
- Trabalhar somente em `test/vercel-multitenant` até nova autorização; não publicar em Production.
- Não habilitar billing pago sem autorização explícita.
- Preservar limite de 12 Vercel serverless Functions; preferir reutilizar API/função existente.
- Não criar biblioteca própria no Reports.
- Para qualquer integração nova, responder: “Conseguimos obter feedback suficiente e legítimo dessa fonte para produzir inteligência útil ao usuário?”
- Informar limitações destacáveis ao usuário, como PPTX sem preview incorporado.

## Registro de 09/12/2026
- Branch HEAD: `862a2ad1bd6d233d7c61a22ad3b2244f53b3fac0`.
- GitHub Actions: 3 workflows concluídos com sucesso.
- Vercel Preview do SHA: READY, conforme verificação registrada.
- Gemini real: não comprovado.
- Inspeção de arquivos em leitores desktop: não comprovada nesta etapa.
- Production, billing e bancos Supabase: não alterados por esta atualização documental.

## Critério para retomar
Retomar somente quando o usuário voltar a priorizar AI Studio/Chat IA. Começar pelas pendências de validação acima; não repetir Fase 2 nem auditorias gerais sem regressão ou requisito novo.
