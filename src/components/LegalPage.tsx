import type { Language } from '@/i18n';
const EMAIL = 'clarithmia@gmail.com';
type Props = { document: 'privacy' | 'terms'; language: Language };
const content = {
  pt: {
    privacy: { title: 'Política de Privacidade', intro: 'Esta política explica como a ClarithmIA trata informações durante o uso da plataforma.', sections: [
      ['1. Responsável', 'A ClarithmIA é uma plataforma de coleta de feedbacks e inteligência. Responsável pelo projeto: Gustavo Developer. Contato: ' + EMAIL + '.'],
      ['2. Informações tratadas', 'Conforme os recursos utilizados, podemos tratar dados de conta (como nome e e-mail), configurações do espaço de trabalho, conteúdo de feedback enviado ou conectado por você e informações técnicas necessárias à operação e segurança do serviço.'],
      ['3. Finalidades', 'Utilizamos informações para fornecer e manter a plataforma, organizar feedbacks, gerar resumos e insights, operar integrações solicitadas, comunicar assuntos da conta e proteger o serviço.'],
      ['4. Integrações', 'Os dados acessíveis por integrações dependem das permissões concedidas e das capacidades e políticas dos provedores externos. Você é responsável por possuir os direitos e a base legal necessários para coletar e enviar o conteúdo.'],
      ['5. Inteligência artificial', 'Conteúdos podem ser processados por sistemas automatizados e de IA para classificação, resumo e geração de insights. Os resultados podem conter imprecisões e devem ser revisados antes de decisões importantes.'],
      ['6. Fornecedores', 'Podemos utilizar fornecedores de hospedagem, infraestrutura, banco de dados, autenticação e serviços necessários à operação. Os termos e salvaguardas desses provedores também podem ser aplicáveis.'],
      ['7. Segurança e retenção', 'Adotamos medidas técnicas e organizacionais razoáveis para proteger informações, mas nenhum método é totalmente seguro. A retenção depende do recurso, das necessidades operacionais e das obrigações legais.'],
      ['8. Seus direitos e solicitações', 'Você pode contatar-nos para solicitar informações, acesso, correção ou exclusão de dados, observadas as hipóteses legais de retenção.'],
      ['9. Atualizações', 'Esta política poderá ser atualizada conforme a evolução da plataforma. A versão vigente ficará disponível nesta página.'],
      ['10. Contato', 'Dúvidas e solicitações de privacidade: ' + EMAIL + '.']
    ]},
    terms: { title: 'Termos de Serviço', intro: 'Estes Termos regem o acesso e a utilização da plataforma ClarithmIA. Ao criar uma conta ou utilizar o serviço, você concorda com eles.', sections: [
      ['1. Sobre o serviço', 'A ClarithmIA oferece ferramentas para coletar, organizar, analisar e gerar insights a partir de feedbacks e opiniões. Os recursos podem evoluir ou ser descontinuados.'],
      ['2. Conta e segurança', 'Você deve fornecer informações corretas, proteger suas credenciais e comunicar suspeitas de acesso não autorizado. Você é responsável pelas atividades realizadas em sua conta.'],
      ['3. Uso permitido', 'É proibido utilizar a plataforma para fins ilícitos, violar direitos de terceiros, enviar conteúdo malicioso, tentar acesso não autorizado ou prejudicar o serviço ou outras pessoas.'],
      ['4. Conteúdo e direitos', 'Você permanece responsável pelo conteúdo enviado ou conectado e declara possuir os direitos, permissões e base legal necessários para fornecê-lo e autorizar seu processamento.'],
      ['5. Serviços de terceiros', 'Integrações dependem de provedores externos, APIs, permissões e disponibilidade. A ClarithmIA não controla esses serviços nem garante sua disponibilidade contínua.'],
      ['6. Insights de IA', 'Análises, classificações, resumos e recomendações são recursos informativos de apoio, não garantias ou aconselhamento profissional. Revise os resultados antes de tomar decisões.'],
      ['7. Disponibilidade', 'Buscamos manter um serviço confiável, mas não garantimos operação ininterrupta ou livre de erros. Recursos podem ser alterados por motivos técnicos, legais, de segurança ou evolução do produto.'],
      ['8. Suspensão e encerramento', 'Podemos restringir o acesso quando necessário para proteger a plataforma, cumprir a lei ou combater uso indevido. Você pode deixar de utilizar o serviço a qualquer momento.'],
      ['9. Responsabilidade', 'Na medida permitida pela legislação, o serviço é fornecido conforme sua disponibilidade. Nada exclui direitos ou responsabilidades que não possam ser legalmente excluídos.'],
      ['10. Alterações', 'Estes Termos podem ser revisados. A versão atualizada será publicada nesta página.'],
      ['11. Contato', 'Dúvidas sobre estes Termos: ' + EMAIL + '. Responsável pelo projeto: Gustavo Developer.']
    ]}
  },
  en: {
    privacy: { title: 'Privacy Policy', intro: 'This policy explains how ClarithmIA handles information when you use the platform.', sections: [
      ['1. Responsible party', 'ClarithmIA is a feedback collection and intelligence platform. Project responsibility: Gustavo Developer. Contact: ' + EMAIL + '.'],
      ['2. Information processed', 'Depending on the features used, information may include account details, workspace settings, feedback submitted or connected by you, and technical information needed to operate and secure the service.'],
      ['3. Purposes', 'Information is used to provide and maintain the platform, organize feedback, generate summaries and insights, operate requested integrations, communicate about accounts, and protect the service.'],
      ['4. Integrations', 'Data available through integrations depends on the permissions you grant and each external provider’s capabilities and policies. You are responsible for having the rights and lawful basis required to collect and submit content.'],
      ['5. AI processing', 'Content may be processed by automated and AI systems for classification, summarization, and insights. Outputs may be inaccurate and should be reviewed before important decisions.'],
      ['6. Providers', 'We may use hosting, infrastructure, database, authentication, and other providers needed to operate the platform. Their terms and safeguards may also apply.'],
      ['7. Security and retention', 'We apply reasonable technical and organizational safeguards, but no method is completely secure. Retention depends on the feature, operational needs, and legal obligations.'],
      ['8. Your requests', 'You may contact us to request information, access, correction, or deletion, subject to lawful retention requirements.'],
      ['9. Updates', 'This policy may change as the platform evolves. The current version will be published on this page.'],
      ['10. Contact', 'Privacy questions and requests: ' + EMAIL + '.']
    ]},
    terms: { title: 'Terms of Service', intro: 'These Terms govern access to and use of the ClarithmIA platform. By creating an account or using the service, you agree to them.', sections: [
      ['1. The service', 'ClarithmIA provides tools to collect, organize, analyze, and generate insights from feedback and opinions. Features may evolve or be discontinued.'],
      ['2. Accounts and security', 'You must provide accurate information, protect your credentials, and report suspected unauthorized access. You are responsible for activity under your account.'],
      ['3. Acceptable use', 'You may not use the platform unlawfully, infringe third-party rights, submit malicious content, attempt unauthorized access, or harm the service or others.'],
      ['4. Content and rights', 'You remain responsible for content you submit or connect and represent that you have the rights, permissions, and lawful basis required to provide and authorize its processing.'],
      ['5. Third-party services', 'Integrations depend on external providers, APIs, permissions, and availability. ClarithmIA does not control those services or guarantee their continued availability.'],
      ['6. AI insights', 'Analyses, classifications, summaries, and recommendations are informational aids, not guarantees or professional advice. Review outputs before making decisions.'],
      ['7. Availability', 'We aim to provide a reliable service but do not guarantee uninterrupted or error-free operation. Features may change for technical, legal, security, or product reasons.'],
      ['8. Suspension and termination', 'We may restrict access when needed to protect the platform, comply with law, or address misuse. You may stop using the service at any time.'],
      ['9. Liability', 'To the extent permitted by law, the service is provided on an as-available basis. Nothing excludes rights or liabilities that cannot legally be excluded.'],
      ['10. Changes', 'These Terms may be revised. The current version will be published on this page.'],
      ['11. Contact', 'Questions about these Terms: ' + EMAIL + '. Project responsibility: Gustavo Developer.']
    ]}
  }
};
export default function LegalPage({ document, language }: Props) {
  const locale = language === 'pt' ? content.pt : content.en;
  const page = locale[document];
  return <main className="legal-page"><div className="legal-shell">
    <header className="legal-topbar"><a className="legal-brand" href="/">ClarithmIA<span>.</span></a><a className="legal-back" href="/">{language === 'pt' ? 'Voltar ao site' : 'Back to website'}</a></header>
    <article className="legal-content"><p className="legal-eyebrow">CLARITHMIA · {document === 'privacy' ? 'PRIVACY' : 'TERMS'}</p><h1>{page.title}</h1><p className="legal-intro">{page.intro}</p><p className="legal-updated">{language === 'pt' ? 'Última atualização: 20 de novembro de 2026' : 'Last updated: November 20, 2026'}</p>
      <div className="legal-sections">{page.sections.map(([heading, body]) => <section key={heading}><h2>{heading}</h2><p>{body}</p></section>)}</div>
      <footer className="legal-footer"><span>Gustavo Developer · ClarithmIA</span><a href={`mailto:${EMAIL}`}>{EMAIL}</a></footer>
    </article>
  </div></main>;
}