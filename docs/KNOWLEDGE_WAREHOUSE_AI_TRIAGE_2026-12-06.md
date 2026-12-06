# Curadoria preliminar assistida por IA — Warehouse (2026-12-06)

## Escopo e método

Triagem autorizada pelo usuário em 2026-12-06. Os rótulos abaixo são **preliminares, assistidos por IA e baseados nos abstracts disponíveis**; não são julgamento humano independente, ground truth definitivo nem avaliação de texto integral.

Escala contextual por consulta:
- **3 — direta:** o abstract aborda diretamente o tema e a intenção da consulta.
- **2 — parcial:** aborda parte relevante do tema, mas com escopo ou população mais estreitos.
- **1 — fraca/adjacente:** há relação útil, mas não responde diretamente à intenção principal.
- **0 — irrelevante:** não há relação substantiva com a consulta.

A nota é relativa à consulta indicada, não uma classificação absoluta da qualidade científica do artigo. Um mesmo artigo pode ser útil em um domínio e inadequado em outro.

## Julgamentos preliminares

| Consulta | DOI | Título resumido | Nota | Fundamentação |
|---|---|---|---:|---|
| Patient communication | 10.1001/jamanetworkopen.2026.39990 | Clinician Bias and Patient Experience in Cancer Genetic Counseling | 3 | Estuda comunicação paciente-clínico e associações com aliança terapêutica, satisfação e conflito decisório; alinhamento direto com experiência e comunicação do paciente. |
| Patient service quality | 10.1002/msc.70272 | Clinical, Patient Experience and Service Outcomes of a Leisure Centre-Based NHS Musculoskeletal Physiotherapy Service | 3 | Avalia serviço de fisioterapia, resultados de serviço e experiência/satisfação dos pacientes. |
| Patient service quality | 10.3390/jcm15176775 | Discharge Readiness and Patient Experience in the Hospital-to-Home Transition After Digestive Surgery | 3 | Mede experiência relatada pelo paciente, informação, expectativas, prontidão para alta e suporte após alta. |
| Patient service quality | 10.3389/fpubh.2026.1977125 | A cross-sectional study on hospital support services quality from the perspective of patient experience | 3 | Avalia diretamente qualidade de serviços de apoio hospitalar a partir da experiência e satisfação dos pacientes. |
| Patient surveys and feedback | 10.1210/jendso/bvag260 | Improving the patient experience of adrenal vein sampling: a multicenter survey and counseling checklist | 3 | Pesquisa multicêntrica com respostas fechadas e abertas sobre experiência do paciente, gerando temas e melhorias de aconselhamento. |
| Patient surveys and feedback | 10.1007/s11060-026-05878-9 | Adapting patient experience measurement to care trajectory in a multidisciplinary brain metastases program | 3 | Avalia viabilidade e interpretação de pesquisa de experiência do paciente, incluindo respostas abertas e limitações de aplicabilidade dos itens. |
| Customer support feedback | 10.1093/jalm/jfag165 | Patient Experience with Phlebotomy and Laboratory Testing at a University Hospital | 1 | Contém NPS, CES, entrevistas e sugestões concretas de melhoria, mas trata de uma jornada de serviço laboratorial hospitalar; é adjacente, não evidência direta de suporte ao cliente em contexto empresarial genérico. |

## Síntese

- 7 candidatos distintos com abstract foram triados: **6 diretamente relevantes (nota 3)** para as consultas específicas e **1 adjacente/fraco (nota 1)** para customer support genérico.
- O artigo de flebotomia não deve ser descartado como inútil: pode apoiar análises de feedback em serviços de saúde e experiência em pontos de contato. Deve, porém, ser marcado como inadequado ou de baixa relevância para uma consulta genérica sobre suporte ao cliente fora desse contexto.
- Os seis julgamentos diretos são válidos apenas para as consultas específicas de experiência/comunicação/qualidade/pesquisa de pacientes; não devem ser extrapolados para CX empresarial, creators, produto, UX ou employee experience.
- Candidatos sem abstract permanecem sem rótulo. Não inferir relevância forte apenas por título, DOI ou score lexical.
- Não calcular métricas globais de precisão/recall a partir desta amostra pequena e concentrada em saúde. Primeiro é necessário completar controles negativos e cobrir domínios não médicos com evidência legítima.

## Verificação TEST / PRIMARY

Executada a fila de julgamento em modo somente leitura nos projetos TEST (`gzxvyfhaxeyurdkqdvwm`) e PRIMARY (`tawvmtfqvcniaoqovpzq`). Os resultados da fila foram funcionalmente equivalentes; IDs internos podem diferir.

Verificação adicional da coleção ativa de abstracts:
- 16 documentos com abstract em cada banco;
- 16 DOIs distintos em cada banco;
- fingerprint agregado de DOI + hash do abstract idêntico nos dois bancos: `18d74260d9a10642bed82e2117a3d381`.

Nenhum dado, schema, RPC, ingestão, busca de produção ou função Vercel foi alterado. Nenhum novo provedor foi integrado.

## Próxima etapa

1. Manter estes sete julgamentos em registro documental, separados de ground truth humano.
2. Montar controles negativos/positivos não médicos somente com evidência disponível e sem adicionar fontes nesta fase.
3. Separar nos relatórios cobertura insuficiente, relevância do candidato e qualidade de ordenação da busca.
4. Validar a recuperação em TEST e PRIMARY sem promover a triagem assistida por IA a rótulo definitivo.
