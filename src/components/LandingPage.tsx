import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  FileText,
  Lock,
  QrCode,
  ShieldCheck,
  X,
} from 'lucide-react';
import { JusTriagemLogo } from './JusTriagemLogo';

interface LandingPageProps {
  onStartFreeDemo: () => void;
  onStartPurchase: () => void;
  onGoToLogin: () => void;
  onQuickSandboxDemo: () => void;
}

type LegalModalDoc = 'termos' | 'privacidade' | 'reembolso' | null;

const FAQ_ITEMS = [
  {
    q: 'A IA calcula prazos processuais ou substitui o advogado?',
    a: 'Nunca. A IA apenas organiza o relato enviado pelo cliente em uma ficha estruturada, marcando incertezas como "a confirmar". A revisão é obrigatória e todo prazo processual ou interno só entra na agenda quando informado e confirmado manualmente pelo(a) advogado(a).',
  },
  {
    q: 'Como funciona o pagamento único de R$ 400?',
    a: 'Você paga R$ 400,00 uma única vez, sem mensalidade, e libera o uso definitivo para o seu escritório (de 1 a 5 advogados/associados) na plataforma.',
  },
  {
    q: 'O que está incluído na demonstração gratuita?',
    a: 'Ao clicar em "Testar grátis", você cadastra seu escritório com verificação em duas etapas (2FA) e pode conduzir 1 atendimento completo do início ao fim (consentimento LGPD, áudio ou texto, ficha revisada, prazo e proposta Pix). Ao adquirir a licença definitiva, tudo o que você cadastrou continua salvo na mesma conta.',
  },
  {
    q: 'Os dados dos clientes ficam isolados entre escritórios?',
    a: 'Sim. Cada escritório opera em ambiente isolado por identificador próprio, com criptografia em trânsito e em repouso dos relatos e transcrições, registro de acessos e exportação/exclusão LGPD. Nem a administração do sistema tem acesso aos relatos dos seus clientes.',
  },
  {
    q: 'Como o cliente paga os honorários do meu escritório?',
    a: 'Após confirmar a revisão da ficha, você preenche a proposta de honorários e o sistema gera o QR Code e o Pix Copia e Cola usando a chave Pix do próprio escritório, com registro manual após conferência do extrato.',
  },
];

export function LandingPage({
  onStartFreeDemo,
  onStartPurchase,
  onGoToLogin,
  onQuickSandboxDemo,
}: LandingPageProps) {
  const [legalModal, setLegalModal] = useState<LegalModalDoc>(null);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <JusTriagemLogo size={34} />
            <span className="text-lg font-bold tracking-tight text-[#162947]">JusTriagem</span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onGoToLogin}
              className="min-h-[42px] px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:text-[#162947] rounded-xl hover:bg-slate-100 transition-colors whitespace-nowrap"
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={onStartFreeDemo}
              className="min-h-[42px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap"
            >
              Testar grátis
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#162947]">
                Para advogados autônomos e escritórios de 1 a 5 pessoas
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight text-[#162947] leading-[1.15]">
                Relato do cliente vira ficha pronta, com prazo e honorários organizados
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                Receba áudios ou mensagens desorganizadas, registre o consentimento LGPD versionado,
                revise a ficha com segurança ao lado do relato original e feche honorários via Pix do
                seu próprio escritório.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onStartFreeDemo}
                  className="min-h-[50px] px-6 py-3 bg-[#162947] hover:bg-[#1E3A63] text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>Testar grátis (1 atendimento)</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onStartPurchase}
                  className="min-h-[50px] px-6 py-3 bg-[#78B833] hover:bg-[#67A328] text-slate-950 text-sm font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>Comprar agora — R$ 400</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#162947]" />
                  <span>IA não calcula prazos processuais</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-[#162947]" />
                  <span>Dados isolados por escritório e cifrados</span>
                </span>
              </div>
            </div>

            {/* Price Anchor Card */}
            <div className="lg:col-span-5">
              <div className="bg-[#162947] text-white rounded-2xl p-6 sm:p-7 space-y-5 border border-[#1E3A63]">
                <div className="space-y-1">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#B6E246]">
                    Licença definitiva do escritório
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl sm:text-4xl font-extrabold font-mono-tabular">
                      R$ 400
                    </span>
                    <span className="text-sm text-slate-300">pagamento único, sem mensalidade</span>
                  </div>
                </div>

                <ul className="space-y-2.5 text-sm text-slate-100">
                  {[
                    'Até 5 advogados ou associados no mesmo escritório',
                    'Transcrição de áudio e triagem sem inventar fatos',
                    'Revisão obrigatória lado a lado com o relato original',
                    'Agenda manual de prazos com alertas em 7, 3 e 1 dia',
                    'Propostas em branco com Pix do escritório e PDF LGPD',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-[#B6E246] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <div className="pt-2 space-y-2.5">
                  <button
                    type="button"
                    onClick={onStartPurchase}
                    className="w-full min-h-[48px] px-5 py-3 bg-[#B6E246] hover:bg-[#A6D338] text-[#162947] text-sm font-bold rounded-xl transition-colors whitespace-nowrap"
                  >
                    Comprar agora (Pix ou Cartão)
                  </button>
                  <button
                    type="button"
                    onClick={onQuickSandboxDemo}
                    className="w-full min-h-[42px] px-4 py-2 border border-white/25 hover:bg-white/10 text-white text-xs font-medium rounded-xl transition-colors"
                  >
                    Ver ambiente de demonstração com dados fictícios
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works in 3 steps */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-8">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold text-[#162947]">Como funciona em 3 passos</h2>
            <p className="mt-1.5 text-sm sm:text-base text-slate-600">
              Fluxo objetivo pensado para atender pelo celular ou computador sem perder controle jurídico.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-tabular text-[#162947]">PASSO 01</span>
                <FileText className="w-5 h-5 text-[#162947]" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Consentimento LGPD e envio do relato
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Cadastre o cliente, registre o aceite do termo versionado (data, hora e canal) e envie
                texto ou áudio para transcrição literal.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-tabular text-[#162947]">PASSO 02</span>
                <ShieldCheck className="w-5 h-5 text-[#162947]" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Ficha estruturada e revisão obrigatória
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Só entra como fato o que o cliente relatou. Sugestões e lacunas ficam separadas como
                &ldquo;a confirmar&rdquo; para conferência ao lado do relato original.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold font-mono-tabular text-[#162947]">PASSO 03</span>
                <div className="flex items-center gap-1.5 text-[#162947]">
                  <CalendarClock className="w-5 h-5" />
                  <QrCode className="w-5 h-5" />
                </div>
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Prazos confirmados e cobrança via Pix
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Registre prazos manualmente com alertas em 7, 3 e 1 dia e gere propostas de honorários
                com confirmação final antes do QR Code Pix.
              </p>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section className="bg-white border-t border-slate-200">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[#162947]">Perguntas frequentes</h2>
              <p className="mt-1 text-sm text-slate-600">
                Dúvidas objetivas sobre limites da IA, segurança, teste grátis e licença única.
              </p>
            </div>

            <div className="space-y-3">
              {FAQ_ITEMS.map((item) => (
                <div
                  key={item.q}
                  className="p-5 rounded-2xl border border-slate-200 bg-[#F7F8FA] space-y-1.5"
                >
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">{item.q}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="bg-[#162947] text-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <JusTriagemLogo size={30} />
              <div>
                <div className="text-sm font-bold text-white">JusTriagem · AVATIX</div>
                <div className="text-xs text-slate-300">
                  Contato comercial e suporte:{' '}
                  <a
                    href="mailto:comercial@avatix.com.br"
                    className="underline hover:text-white"
                  >
                    comercial@avatix.com.br
                  </a>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <button
                type="button"
                onClick={() => setLegalModal('termos')}
                className="hover:text-white underline"
              >
                Termos de Uso
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('privacidade')}
                className="hover:text-white underline"
              >
                Política de Privacidade
              </button>
              <button
                type="button"
                onClick={() => setLegalModal('reembolso')}
                className="hover:text-white underline"
              >
                Política de Reembolso
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-white/15 text-xs text-slate-300 leading-relaxed">
            Aviso profissional: O JusTriagem é uma ferramenta de organização de triagem jurídica. A
            inteligência artificial não presta aconselhamento jurídico, não substitui o(a) advogado(a)
            e nunca calcula nem confirma prazos processuais.
          </div>
        </div>
      </footer>

      {legalModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white text-slate-900 border border-slate-200 rounded-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {legalModal === 'termos'
                  ? 'Termos de Uso — JusTriagem (AVATIX)'
                  : legalModal === 'privacidade'
                    ? 'Política de Privacidade e LGPD'
                    : 'Política de Reembolso (Compra Única)'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {legalModal === 'termos' && (
              <div className="text-xs text-slate-700 space-y-2.5 leading-relaxed">
                <p>
                  1. O JusTriagem disponibiliza ferramentas de triagem inicial, organização de relatos,
                  controle manual de prazos e geração de propostas de honorários via Pix para
                  advogados e escritórios de até 5 usuários.
                </p>
                <p>
                  2. A IA utilizada apoia a transcrição e estruturação preliminar do relato, sem
                  caráter opinativo e sem cálculo ou confirmação de prazos processuais. A revisão e
                  conferência jurídica competem exclusivamente ao profissional habilitado na OAB.
                </p>
                <p>
                  3. O plano de demonstração gratuita inclui 1 atendimento completo. A licença
                  definitiva custa R$ 400,00 em pagamento único para o escritório cadastrado.
                </p>
              </div>
            )}

            {legalModal === 'privacidade' && (
              <div className="text-xs text-slate-700 space-y-2.5 leading-relaxed">
                <p>
                  1. Cada escritório possui isolamento completo dos seus atendimentos, prazos,
                  propostas e registros de acesso. Relatos e transcrições são armazenados cifrados em
                  repouso.
                </p>
                <p>
                  2. A administração da plataforma (AVATIX) acompanha apenas metadados cadastrais e
                  de faturamento, sem acesso ao conteúdo dos relatos ou documentos dos clientes do
                  escritório.
                </p>
                <p>
                  3. O titular do escritório pode exportar (JSON/PDF) e excluir definitivamente os
                  dados de seus clientes a qualquer momento em conformidade com a Lei nº 13.709/2018
                  (LGPD). Dúvidas: comercial@avatix.com.br.
                </p>
              </div>
            )}

            {legalModal === 'reembolso' && (
              <div className="text-xs text-slate-700 space-y-2.5 leading-relaxed">
                <p>
                  1. A licença definitiva do JusTriagem (R$ 400,00 em pagamento único) conta com
                  direito de arrependimento e reembolso integral em até 7 (sete) dias corridos após
                  a confirmação do pagamento, conforme o art. 49 do Código de Defesa do Consumidor.
                </p>
                <p>
                  2. Para solicitar cancelamento ou estorno dentro do prazo, envie um e-mail para{' '}
                  <strong>comercial@avatix.com.br</strong> informando o e-mail do escritório e o
                  código do recibo.
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="min-h-[42px] px-4 py-2 bg-[#162947] text-white text-xs font-semibold rounded-xl"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
