import React, { useEffect } from 'react';
import { ArrowLeft, Mail, ShieldCheck, FileText } from 'lucide-react';
import { JusTriagemLogo } from './JusTriagemLogo';

export type LegalPageSlug = 'privacidade' | 'termos';

interface LegalPageViewProps {
  page: LegalPageSlug;
  onNavigate: (path: string) => void;
}

const EFFECTIVE_DATE = '28/12/2026';
const CONTACT_EMAIL = 'comercial@avatix.com.br';

function createSpaClickHandler(path: string, onNavigate: (path: string) => void) {
  return (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(path);
  };
}

export function LegalPageView({ page, onNavigate }: LegalPageViewProps) {
  const isPrivacy = page === 'privacidade';

  useEffect(() => {
    const prevTitle = document.title;
    document.title = isPrivacy
      ? 'Política de Privacidade — JusTriagem'
      : 'Termos de Uso — JusTriagem';
    return () => {
      document.title = prevTitle;
    };
  }, [isPrivacy]);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
      const target = document.getElementById(hash);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
    }
    window.scrollTo({ top: 0 });
  }, [page]);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={createSpaClickHandler('/', onNavigate)}
            className="flex items-center gap-2.5 shrink-0 hover:opacity-90 transition-opacity"
          >
            <JusTriagemLogo size={32} />
            <span className="text-lg font-bold tracking-tight text-[#162947]">JusTriagem</span>
          </a>

          <div className="flex items-center gap-2 sm:gap-3">
            <a
              href={isPrivacy ? '/termos' : '/privacidade'}
              onClick={createSpaClickHandler(isPrivacy ? '/termos' : '/privacidade', onNavigate)}
              className="hidden sm:inline-flex min-h-[40px] items-center px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-[#162947] rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              {isPrivacy ? 'Termos de Uso' : 'Política de Privacidade'}
            </a>
            <a
              href="/"
              onClick={createSpaClickHandler('/', onNavigate)}
              className="min-h-[40px] px-3.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar ao início</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <article className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 space-y-8">
          <header className="space-y-3 pb-6 border-b border-slate-200">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#162947]">
              {isPrivacy ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>JusTriagem · AVATIX</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#162947]">
              {isPrivacy
                ? 'Política de Privacidade e Proteção de Dados (LGPD)'
                : 'Termos de Uso'}
            </h1>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600">
              <span>
                <strong>Vigência:</strong> {EFFECTIVE_DATE}
              </span>
              <span>
                <strong>Controlador / Responsável:</strong> AVATIX
              </span>
              <span>
                <strong>Contato:</strong>{' '}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="text-[#162947] underline font-medium"
                >
                  {CONTACT_EMAIL}
                </a>
              </span>
            </div>
          </header>

          {isPrivacy ? <PrivacyBody /> : <TermsBody onNavigate={onNavigate} />}

          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Mail className="w-4 h-4 text-[#162947] shrink-0" />
              <span>
                Dúvidas ou solicitações:{' '}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="font-semibold text-[#162947] underline"
                >
                  {CONTACT_EMAIL}
                </a>
              </span>
            </div>

            <a
              href="/"
              onClick={createSpaClickHandler('/', onNavigate)}
              className="min-h-[42px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar para a página inicial</span>
            </a>
          </div>
        </article>
      </main>

      {/* Footer */}
      <footer className="bg-[#162947] text-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5">
            <JusTriagemLogo size={26} />
            <div>
              <div className="font-bold text-white">JusTriagem · AVATIX</div>
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="text-slate-300 hover:text-white underline"
              >
                {CONTACT_EMAIL}
              </a>
            </div>
          </div>

          <nav aria-label="Links legais" className="flex flex-wrap items-center gap-4">
            <a
              href="/"
              onClick={createSpaClickHandler('/', onNavigate)}
              className="hover:text-white underline"
            >
              Página inicial
            </a>
            <a
              href="/termos"
              onClick={createSpaClickHandler('/termos', onNavigate)}
              className={`hover:text-white underline ${!isPrivacy ? 'font-bold text-white' : ''}`}
            >
              Termos de Uso
            </a>
            <a
              href="/privacidade"
              onClick={createSpaClickHandler('/privacidade', onNavigate)}
              className={`hover:text-white underline ${isPrivacy ? 'font-bold text-white' : ''}`}
            >
              Política de Privacidade
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function PrivacyBody() {
  return (
    <div className="space-y-6 text-sm text-slate-700 leading-relaxed">
      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          1. Quem é o controlador e canal de contato
        </h2>
        <p>
          O aplicativo <strong>JusTriagem</strong> (<strong>justriagem.avatix.com.br</strong>) é
          operado pela <strong>AVATIX</strong>, que atua como controladora dos dados cadastrais e de
          faturamento das contas de escritório e como operadora técnica dos dados de clientes
          inseridos por cada escritório usuário. Para dúvidas sobre privacidade, segurança ou
          exercício de direitos previstos na Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº
          13.709/2018), entre em contato pelo e-mail{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#162947] underline font-medium">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">2. Quais dados coletamos</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Autenticação com Google (ou cadastro por e-mail):</strong> nome, endereço de
            e-mail verificado e identificador único da conta Google (UID) fornecido no login, ou
            nome, e-mail, registro OAB opcional e senha armazenada apenas em formato criptografado
            (hash) quando o escritório opta pelo cadastro com e-mail e senha.
          </li>
          <li>
            <strong>Dados do escritório e equipe:</strong> nome do escritório, membros vinculados
            (função titular ou associado), cidade e chave Pix configurada pelo próprio escritório
            para emissão das propostas de honorários aos seus clientes.
          </li>
          <li>
            <strong>Atendimentos e relatos inseridos pelo escritório:</strong> nome e dados de
            contato do cliente, registro versionado de consentimento LGPD (data, hora, canal e
            finalidade), relatos em texto ou áudio, transcrição, ficha de triagem revisada,
            documentos anexados, prazos confirmados manualmente e propostas de honorários.
          </li>
          <li>
            <strong>Dados de pagamento e cobrança (Asaas):</strong> CPF ou CNPJ informado para
            emissão da cobrança única de R$ 400,00, e-mail do responsável, identificador do cliente e
            do pagamento no Asaas, status do pedido e código do recibo. Não armazenamos dados de
            cartão de crédito nos servidores do JusTriagem.
          </li>
          <li>
            <strong>Registros de acesso e auditoria:</strong> histórico de quem acessou, criou,
            editou, exportou ou excluiu registros dentro do escritório, além de logs administrativos
            de ativação/bloqueio de contas.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          3. Finalidade do tratamento
        </h2>
        <p>Os dados são tratados exclusivamente para:</p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>autenticar usuários autorizados e manter sessões seguras por escritório;</li>
          <li>
            registrar o consentimento LGPD do cliente e apoiar a transcrição e organização inicial
            de relatos em fichas editáveis;
          </li>
          <li>
            permitir a revisão obrigatória pelo(a) advogado(a), gestão manual de prazos e emissão de
            propostas de honorários via Pix usando a chave do próprio escritório;
          </li>
          <li>
            processar a contratação da licença única de R$ 400,00, liberar o acesso e emitir recibo;
          </li>
          <li>
            manter trilha de auditoria, prevenir uso indevido, cumprir obrigações legais e realizar
            cópias de segurança (backups) criptografadas.
          </li>
        </ul>
        <p>
          O JusTriagem <strong>não vende</strong> dados pessoais, não exibe anúncios de terceiros e
          não utiliza os relatos dos clientes dos escritórios para fins publicitários.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          4. Criptografia e isolamento entre escritórios
        </h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Em trânsito e em repouso:</strong> toda comunicação com o aplicativo utiliza
            HTTPS. Relatos originais e transcrições dos clientes são gravados no banco de dados
            criptografados com <strong>AES-256-GCM</strong>. Os tokens de sessão são armazenados
            apenas em forma de hash criptográfico.
          </li>
          <li>
            <strong>Isolamento por escritório:</strong> cada escritório possui um identificador
            próprio e exclusivo (<em>officeId</em>). Atendimentos, prazos, propostas, anexos e logs
            de um escritório não ficam acessíveis a outros escritórios. As regras do banco de dados
            bloqueiam acesso direto pelo navegador: toda leitura e escrita ocorre exclusivamente
            pelo servidor autenticado.
          </li>
          <li>
            <strong>Restrição administrativa:</strong> a administração da AVATIX visualiza apenas
            metadados cadastrais, status da conta, quantidade de atendimentos e informações de
            faturamento — sem acesso ao conteúdo dos relatos, transcrições ou documentos dos
            clientes dos escritórios.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          5. Compartilhamento com serviços essenciais
        </h2>
        <p>
          Para operar a plataforma, determinados dados são processados exclusivamente pelos
          fornecedores necessários ao funcionamento do serviço:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Google / Firebase:</strong> autenticação de usuários via Google Sign-In
            (Firebase Authentication) e armazenamento persistente em banco de dados{' '}
            <strong>Google Cloud Firestore</strong> (região <code>southamerica-east1</code>, São
            Paulo). O uso das informações recebidas das APIs do Google limita-se exclusivamente à
            autenticação e ao funcionamento do JusTriagem.
          </li>
          <li>
            <strong>Asaas:</strong> processamento da cobrança única de R$ 400,00 (Pix ou cartão),
            envio de notificação de confirmação via webhook e vinculação do recibo ao escritório.
          </li>
          <li>
            <strong>Serviço de IA no servidor (Google Gemini API):</strong> utilizado apenas no
            servidor, com chave restrita, para transcrever áudios e estruturar preliminarmente o
            texto do relato enviado pelo escritório. A IA nunca substitui a análise jurídica nem
            calcula ou confirma prazos processuais.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          6. Retenção, exportação e exclusão
        </h2>
        <p>
          Os dados permanecem armazenados enquanto a conta do escritório estiver ativa ou pelo tempo
          necessário para cumprimento de obrigações legais e comprovação de consentimento e
          faturamento. O titular do escritório pode, a qualquer momento e diretamente no aplicativo:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>exportar os dados completos de um atendimento em JSON e comprovantes em PDF;</li>
          <li>
            excluir definitivamente os registros de um atendimento (relato, ficha, anexos, prazos e
            propostas vinculadas). Os registros básicos de auditoria permanecem preservados para
            fins de segurança e comprovação de que a operação foi realizada.
          </li>
        </ul>
        <p>
          Cópias de segurança (backups) administrativas mantêm relatos e transcrições criptografados
          com AES-256-GCM e não incluem senhas nem tokens de sessão ativos. Para encerrar a conta do
          escritório ou solicitar exclusão de dados cadastrais, escreva para{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#162947] underline font-medium">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          7. Seus direitos conforme a LGPD
        </h2>
        <p>
          Nos termos do art. 18 da Lei nº 13.709/2018, os titulares de dados podem solicitar,
          mediante confirmação de identidade:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>confirmação da existência de tratamento e acesso aos dados pessoais;</li>
          <li>correção de dados incompletos, inexatos ou desatualizados;</li>
          <li>anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos;</li>
          <li>portabilidade ou exportação dos dados, observados os segredos aplicáveis;</li>
          <li>
            informação sobre o compartilhamento de dados com fornecedores e revogação de
            consentimento, quando aplicável.
          </li>
        </ul>
        <p>
          Quando o pedido se referir a um cliente final atendido por um escritório usuário, o
          titular deve contatar diretamente o próprio escritório responsável pelo atendimento (que
          atua como controlador perante seu cliente), podendo também acionar{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#162947] underline font-medium">
            {CONTACT_EMAIL}
          </a>{' '}
          para encaminhamento técnico.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          8. Atualizações desta política
        </h2>
        <p>
          Esta Política de Privacidade pode ser atualizada para refletir melhorias de segurança,
          mudanças de fornecedores ou exigências legais. A data de vigência exibida no topo indica a
          versão em vigor.
        </p>
      </section>
    </div>
  );
}

function TermsBody({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="space-y-6 text-sm text-slate-700 leading-relaxed">
      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">1. Objeto do serviço</h2>
        <p>
          O <strong>JusTriagem</strong>, operado pela <strong>AVATIX</strong>, é um aplicativo web
          voltado a advogados autônomos e pequenos escritórios (de 1 a 5 usuários) para organizar a
          triagem inicial de atendimentos: cadastro de cliente com consentimento LGPD versionado,
          envio de relato em texto ou áudio, geração de ficha editável, revisão obrigatória pelo
          advogado, agenda manual de prazos (com alertas em 7, 3 e 1 dia) e propostas de honorários
          com cobrança Pix usando a chave do próprio escritório.
        </p>
        <p>
          Não fazem parte do escopo do JusTriagem: geração automática de petições, pesquisa de
          jurisprudência, chat próprio com clientes, protocolo ou integração direta com sistemas de
          tribunais e simulação de audiências.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          2. Acesso, demonstração gratuita e conta
        </h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            O acesso principal é realizado por meio de <strong>Entrar com Google</strong> (ou
            cadastro secundário com e-mail e senha), sem etapa adicional de código 2FA.
          </li>
          <li>
            Contas novas iniciam em <strong>demonstração gratuita com limite de 1 atendimento completo</strong>.
            Após atingir esse limite, a criação de um 2º atendimento fica bloqueada até a aquisição
            da licença definitiva.
          </li>
          <li>
            O ambiente de demonstração rápida com dados fictícios serve apenas para avaliação
            visual do fluxo e não deve ser usado para inserir dados reais de clientes.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          3. Preço, pagamento único, franquia mensal e pacotes extras
        </h2>
        <p>
          A licença definitiva do JusTriagem para o escritório cadastrado (até 5 advogados ou
          associados) custa <strong>R$ 400,00 em pagamento único, sem mensalidade</strong>, e inclui{' '}
          <strong>triagem por texto ilimitada</strong>, <strong>30 minutos/mês</strong> de
          transcrição de áudio e <strong>2 backups/mês</strong> do escritório.
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            O pagamento é processado pelo provedor <strong>Asaas</strong> (Pix ou cartão).
          </li>
          <li>
            Confirmado o pagamento pelo webhook do Asaas, a conta é liberada automaticamente com
            emissão de recibo e preservação integral dos dados já cadastrados durante a
            demonstração gratuita.
          </li>
          <li>
            <strong>Pacotes extras opcionais (aba Plano):</strong> caso o escritório ultrapasse a
            franquia mensal de áudio ou backups, poderá adquirir pacotes avulsos de áudio que não
            expiram na virada do mês (+60 min por R$ 29,00 ou +180 min por R$ 69,00) ou a{' '}
            <strong>Manutenção &amp; Expansão Trimestral opcional</strong> (R$ 50,00 por 90 dias,
            com +120 min/mês de áudio e +4 backups/mês extras, sem renovação automática forçada).
          </li>
          <li>
            Os honorários cobrados pelo escritório aos seus clientes não passam pela AVATIX: o QR
            Code Pix gerado nas propostas utiliza a chave Pix cadastrada pelo próprio escritório, e
            a conferência e baixa do pagamento são manuais.
          </li>
        </ul>
      </section>

      <section id="reembolso" className="space-y-2 scroll-mt-24">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          4. Cancelamento e reembolso
        </h2>
        <p>
          A licença definitiva adquirida por pagamento único de R$ 400,00 conta com direito de
          arrependimento e <strong>reembolso integral em até 7 (sete) dias corridos</strong> após a
          confirmação do pagamento, nos termos do art. 49 do Código de Defesa do Consumidor.
        </p>
        <p>
          Para solicitar cancelamento ou estorno dentro desse prazo, envie um e-mail para{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#162947] underline font-medium">
            {CONTACT_EMAIL}
          </a>{' '}
          informando o e-mail cadastrado do escritório e o código do recibo.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          5. Revisão obrigatória e limites da inteligência artificial
        </h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Revisão humana obrigatória:</strong> toda ficha estruturada exige conferência e
            confirmação expressa do(a) advogado(a) responsável ao lado do relato original antes da
            emissão de propostas de honorários.
          </li>
          <li>
            <strong>A IA nunca calcula nem confirma prazos processuais:</strong> datas, contagens
            em dias úteis ou corridos e compromissos processuais ou internos devem ser verificados e
            informados manualmente pelo(a) profissional.
          </li>
          <li>
            <strong>A IA não substitui o(a) advogado(a):</strong> o recurso de IA apenas transcreve
            áudios e organiza pontos presentes no relato, separando lacunas e sugestões como
            &ldquo;a confirmar&rdquo;. Não há aconselhamento jurídico automatizado.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          6. Responsabilidades do escritório usuário
        </h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            manter sigilo profissional, credenciais de acesso e permissões adequadas entre titular e
            associados;
          </li>
          <li>
            coletar e confirmar a base legal / consentimento LGPD adequado antes de inserir relatos,
            áudios ou documentos de clientes reais;
          </li>
          <li>
            conferir valores, escopo, validade e chave Pix antes de enviar qualquer proposta de
            honorários e antes de registrar baixa manual de pagamento;
          </li>
          <li>
            utilizar o sistema de forma lícita e compatível com o Estatuto da Advocacia e o Código
            de Ética e Disciplina da OAB.
          </li>
        </ul>
        <p>
          O tratamento de dados pessoais e a segurança aplicada pela plataforma são detalhados na{' '}
          <a
            href="/privacidade"
            onClick={createSpaClickHandler('/privacidade', onNavigate)}
            className="text-[#162947] underline font-medium"
          >
            Política de Privacidade
          </a>
          .
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-base sm:text-lg font-bold text-[#162947]">
          7. Suspensão, disponibilidade e atualizações
        </h2>
        <p>
          A AVATIX pode suspender ou bloquear manualmente o acesso de um escritório mediante
          justificativa registrada em log administrativo em casos de violação destes Termos, uso
          indevido ou solicitação cadastral/financeira. Estes Termos podem ser atualizados com a
          indicação de nova data de vigência no topo desta página. Dúvidas:{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#162947] underline font-medium">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>
    </div>
  );
}
