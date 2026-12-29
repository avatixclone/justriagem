import React, { useState } from 'react';
import { CheckCircle2, Copy, QrCode, ShieldAlert } from 'lucide-react';
import type { FeeProposal, LegalCase, Office } from '../types';
import { formatCurrencyBRL } from '../utils/pix';
import { PixQrSvg } from './PixQrSvg';

interface FeesViewProps {
  token: string;
  office: Office;
  proposals: FeeProposal[];
  cases: LegalCase[];
  onOpenCase: (caseId: string) => void;
  onProposalPaid: (prop: FeeProposal, updatedCase: LegalCase | null) => void;
}

export function FeesView({
  token,
  office,
  proposals,
  cases,
  onOpenCase,
  onProposalPaid,
}: FeesViewProps) {
  const [filter, setFilter] = useState<'todas' | 'enviada' | 'paga'>('todas');
  const [activePixModal, setActivePixModal] = useState<FeeProposal | null>(null);
  const [copied, setCopied] = useState(false);
  const [paymentNote, setPaymentNote] = useState('');
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getCaseName = (id: string) => cases.find((c) => c.id === id)?.clientName ?? 'Cliente';

  const filtered = proposals.filter((p) => {
    if (filter === 'todas') return true;
    return p.status === filter;
  });

  const pendingTotal = proposals
    .filter((p) => p.status !== 'paga')
    .reduce((acc, p) => acc + p.amountCents, 0);
  const paidTotal = proposals
    .filter((p) => p.status === 'paga')
    .reduce((acc, p) => acc + p.amountCents, 0);

  const handleMarkPaid = async (propId: string) => {
    if (paymentNote.trim().length < 5) {
      setError('Informe a observação ou número do comprovante para dar baixa manual.');
      return;
    }
    setError(null);
    setMarkingId(propId);
    try {
      const res = await fetch(`/api/proposals/${propId}/mark-paid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ paymentNote: paymentNote.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha ao registrar pagamento.');
        return;
      }
      onProposalPaid(data.proposal as FeeProposal, data.caseItem as LegalCase | null);
      setPaymentNote('');
      setActivePixModal(null);
    } catch {
      setError('Erro de rede ao registrar pagamento.');
    } finally {
      setMarkingId(null);
    }
  };

  const handleCopy = async (payload: string) => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Honorários e cobrança Pix</h1>
        <p className="mt-1 text-sm text-slate-600">
          Chave do escritório: {office.pixKeyType} <span className="font-mono-tabular">{office.pixKey}</span>
        </p>
      </div>

      <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-[#162947] shrink-0 mt-0.5" />
        <span>
          <strong>Confirmação manual obrigatória:</strong> não há consulta automática ao banco. Confira o valor no extrato do escritório antes de registrar a baixa e informe o comprovante.
        </span>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Aguardando confirmação (propostas abertas)</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono-tabular">
            {formatCurrencyBRL(pendingTotal)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Confirmado manualmente via Pix</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 font-mono-tabular">
            {formatCurrencyBRL(paidTotal)}
          </div>
        </div>
      </div>

      <div className="inline-flex p-1 bg-slate-200/70 rounded-xl gap-1">
        {(
          [
            ['todas', `Todas (${proposals.length})`],
            ['enviada', `Aguardando Pix (${proposals.filter((p) => p.status === 'enviada').length})`],
            ['paga', `Pagas (${proposals.filter((p) => p.status === 'paga').length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
          <QrCode className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-medium text-slate-700">Nenhuma proposta nesta lista</div>
          <p className="text-xs text-slate-500">
            Para emitir uma proposta de honorários Pix, abra um atendimento já revisado na aba Ficha.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((prop) => (
            <div
              key={prop.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono-tabular">
                  <button
                    type="button"
                    onClick={() => onOpenCase(prop.caseId)}
                    className="font-sans font-semibold text-[#162947] hover:underline"
                  >
                    {getCaseName(prop.caseId)}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>Validade {new Date(`${prop.validUntil}T12:00:00`).toLocaleDateString('pt-BR')}</span>
                  <span aria-hidden="true">·</span>
                  <span className={prop.status === 'paga' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {prop.status === 'paga' ? 'Baixa manual confirmada' : 'Aguardando conferência'}
                  </span>
                </div>
                <div className="text-lg font-bold text-slate-900 font-mono-tabular">
                  {formatCurrencyBRL(prop.amountCents)}
                </div>
                <div className="text-xs text-slate-600">{prop.paymentTerms}</div>
                {prop.status === 'paga' && prop.registeredBy && (
                  <div className="text-xs text-emerald-700">
                    Baixa por {prop.registeredBy} em{' '}
                    <span className="font-mono-tabular">
                      {prop.paidAt ? new Date(prop.paidAt).toLocaleString('pt-BR') : ''}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setPaymentNote('');
                    setActivePixModal(prop);
                  }}
                  className="min-h-[42px] px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{prop.status === 'paga' ? 'Ver recibo / Pix' : 'Abrir Pix / Dar baixa'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {activePixModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {getCaseName(activePixModal.caseId)}
                </h3>
                <p className="text-sm font-mono-tabular font-semibold text-[#162947]">
                  {formatCurrencyBRL(activePixModal.amountCents)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePixModal(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 min-h-[36px] px-2"
              >
                Fechar
              </button>
            </div>

            <div className="flex flex-col items-center gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <PixQrSvg payload={activePixModal.pixPayload} size={172} />
              <div className="w-full p-2 rounded-lg bg-white border border-slate-200 text-[11px] font-mono-tabular text-slate-600 break-all max-h-20 overflow-y-auto">
                {activePixModal.pixPayload}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(activePixModal.pixPayload)}
                className="w-full min-h-[42px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 rounded-xl inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{copied ? 'Copiado para área de transferência' : 'Copiar Pix Copia e Cola'}</span>
              </button>
            </div>

            {activePixModal.status !== 'paga' ? (
              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <label className="block text-xs font-medium text-slate-700">
                  Observação / número do comprovante conferido no extrato *
                </label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Ex.: Comprovante Pix nº 9912 conferido no extrato"
                  className="w-full min-h-[42px] px-3 py-2 text-xs border border-slate-300 rounded-xl"
                />
                {error && <div className="text-xs text-red-700">{error}</div>}
                <button
                  type="button"
                  onClick={() => handleMarkPaid(activePixModal.id)}
                  disabled={markingId === activePixModal.id || paymentNote.trim().length < 5}
                  className="w-full min-h-[46px] px-4 py-2.5 bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 hover:bg-emerald-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {markingId === activePixModal.id
                      ? 'Confirmando...'
                      : 'Confirmar pagamento manual'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
                <div className="font-semibold">Pagamento confirmado manualmente</div>
                <div>
                  Registrado por <strong>{activePixModal.registeredBy}</strong> em{' '}
                  <span className="font-mono-tabular">
                    {activePixModal.paidAt
                      ? new Date(activePixModal.paidAt).toLocaleString('pt-BR')
                      : ''}
                  </span>
                </div>
                <div>Comprovante/obs.: {activePixModal.paymentNote}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
