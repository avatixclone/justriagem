import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ADDON_PACKAGES,
  PRODUCT_PRICE_CENTS,
  type Office,
  type OfficeUsageSummary,
  type OrderType,
  type PurchaseOrder,
} from '../types';
import { formatCurrencyBRL } from '../utils/pix';
import { downloadPurchaseReceiptPdf } from '../utils/pdfExport';

interface UpgradeCheckoutModalProps {
  token: string;
  office: Office;
  orderType?: OrderType;
  reasonMessage?: string;
  onClose: () => void;
  onUpgraded: (
    updatedOffice: Office,
    paidOrder: PurchaseOrder | null,
    updatedUsage?: OfficeUsageSummary
  ) => void;
}

export function UpgradeCheckoutModal({
  token,
  office,
  orderType = 'license',
  reasonMessage,
  onClose,
  onUpgraded,
}: UpgradeCheckoutModalProps) {
  const isLicense = orderType === 'license';
  const addonDef = isLicense ? null : ADDON_PACKAGES[orderType];
  const priceCents = addonDef ? addonDef.amountCents : PRODUCT_PRICE_CENTS;
  const priceText = formatCurrencyBRL(priceCents);
  const titleText = isLicense
    ? `Liberar ${office.name} — ${priceText}`
    : `${addonDef!.name} — ${priceText}`;
  const eyebrowText = isLicense
    ? 'Licença definitiva · Pagamento único'
    : orderType === 'quarterly_plan'
      ? 'Expansão opcional · 90 dias sem cobrança automática'
      : 'Pacote extra avulso · Não expira';

  const [cpfCnpj, setCpfCnpj] = useState(office.ownerDocument || '');
  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedOffice, setConfirmedOffice] = useState<Office | null>(
    isLicense && office.status === 'ativo' ? office : null
  );

  // Check if a pending order for this orderType already exists when opening modal
  useEffect(() => {
    let active = true;
    const query = `?orderType=${encodeURIComponent(orderType)}`;
    fetch(`/api/billing/status${query}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const found = data.order as PurchaseOrder | null;
        if (found) {
          if (isLicense || found.status === 'pendente') {
            setOrder(found);
          }
        }
        if (isLicense && data.office?.status === 'ativo') {
          setConfirmedOffice(data.office as Office);
          onUpgraded(data.office as Office, found ?? null, data.usage);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, orderType, isLicense, onUpgraded]);

  // Gentle auto-poll while order is pending
  useEffect(() => {
    if (!order || order.status !== 'pendente' || confirmedOffice) return;
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/billing/status?orderId=${encodeURIComponent(order.id)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await res.json();
        const latest = data.order as PurchaseOrder | null;
        if (latest) setOrder(latest);
        const paidNow = isLicense
          ? data.office?.status === 'ativo'
          : latest?.status === 'pago';
        if (paidNow && data.office) {
          setConfirmedOffice(data.office as Office);
          onUpgraded(data.office as Office, latest ?? null, data.usage);
        }
      } catch {
        // ignore transient poll error
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [order, confirmedOffice, token, isLicense, onUpgraded]);

  const handleGenerateCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ownerCpfCnpj: cpfCnpj.trim(), orderType }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível iniciar o checkout no Asaas.');
        return;
      }
      setOrder(data.order as PurchaseOrder);
    } catch {
      setError(`Erro de conexão ao gerar cobrança de ${priceText}.`);
    } finally {
      setLoading(false);
    }
  };

  const handleCheckPayment = async () => {
    setChecking(true);
    setError(null);
    try {
      const query = order
        ? `?orderId=${encodeURIComponent(order.id)}`
        : `?orderType=${encodeURIComponent(orderType)}`;
      const res = await fetch(`/api/billing/status${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      const latest = data.order as PurchaseOrder | null;
      if (latest) setOrder(latest);
      const paidNow = isLicense
        ? data.office?.status === 'ativo'
        : latest?.status === 'pago';
      if (paidNow && data.office) {
        setConfirmedOffice(data.office as Office);
        onUpgraded(data.office as Office, latest ?? null, data.usage);
      } else {
        setError(
          'Pagamento ainda aguardando confirmação do Asaas. Se acabou de pagar via Pix, aguarde alguns segundos.'
        );
      }
    } catch {
      setError('Falha de conexão ao consultar status do pagamento.');
    } finally {
      setChecking(false);
    }
  };

  const handleCopyPix = async () => {
    if (!order?.pixCopyPaste) return;
    try {
      await navigator.clipboard.writeText(order.pixCopyPaste);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Selecione e copie o código Pix manualmente.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#162947]">
              {eyebrowText}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-0.5">{titleText}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {confirmedOffice ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                <span>
                  {isLicense
                    ? 'Licença definitiva confirmada!'
                    : orderType === 'quarterly_plan'
                      ? 'Manutenção & Expansão Trimestral ativada!'
                      : 'Pacote extra de áudio creditado!'}
                </span>
              </div>
              <p className="text-xs leading-relaxed">
                {isLicense
                  ? 'Todos os atendimentos, revisões, prazos e propostas cadastrados na demonstração foram preservados nesta conta definitiva.'
                  : orderType === 'quarterly_plan'
                    ? 'Seu escritório agora conta com +120 min/mês de áudio e +4 backups/mês extras durante 90 dias.'
                    : `Os +${addonDef?.creditAudioMinutes ?? 0} minutos de áudio já foram somados ao saldo extra (que não expira).`}{' '}
                Recibo:{' '}
                <strong className="font-mono-tabular">
                  {order?.receiptCode || confirmedOffice.receiptCode}
                </strong>
                .
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => downloadPurchaseReceiptPdf(confirmedOffice, order)}
                className="flex-1 min-h-[44px] px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Baixar recibo (PDF)</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] px-4 py-2 bg-[#162947] text-white text-xs font-semibold rounded-xl"
              >
                Continuar no escritório
              </button>
            </div>
          </div>
        ) : (
          <>
            {reasonMessage && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
                {reasonMessage}
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#162947] shrink-0 mt-0.5" />
              <span>
                {isLicense ? (
                  <>
                    <strong>Sem perda de dados:</strong> seus atendimentos criados na demonstração
                    continuam salvos no mesmo escritório. Inclui texto ilimitado, 30 min/mês de
                    áudio e 2 backups/mês.
                  </>
                ) : orderType === 'quarterly_plan' ? (
                  <>
                    <strong>Expansão opcional de 90 dias:</strong> soma +120 min/mês de áudio e +4
                    backups/mês extras durante 3 meses, sem cobrança automática recorrente.
                  </>
                ) : (
                  <>
                    <strong>Saldo extra que não expira:</strong> soma +
                    {addonDef?.creditAudioMinutes ?? 0} minutos de transcrição de áudio ao seu
                    escritório assim que o Asaas confirmar o pagamento.
                  </>
                )}
              </span>
            </div>

            {!order || order.status === 'falhou' ? (
              <form onSubmit={handleGenerateCheckout} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CPF ou CNPJ do titular/escritório (exigido pelo Asaas) *
                  </label>
                  <input
                    type="text"
                    value={cpfCnpj}
                    onChange={(e) => setCpfCnpj(e.target.value)}
                    placeholder="Somente números ou formatado"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono-tabular border border-slate-300 rounded-xl"
                    required
                  />
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[48px] px-5 py-3 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {loading
                      ? 'Gerando pagamento no Asaas...'
                      : `Gerar pagamento único (${priceText})`}
                  </span>
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                {order.pixQrCodeBase64 && order.pixCopyPaste && (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-center gap-4">
                    <img
                      src={`data:image/png;base64,${order.pixQrCodeBase64}`}
                      alt="QR Code Pix Asaas"
                      className="w-32 h-32 rounded-lg border border-slate-200 bg-white p-1"
                    />
                    <div className="flex-1 min-w-0 w-full space-y-2">
                      <div className="text-xs font-semibold text-slate-800">
                        Pix imediato ({priceText})
                      </div>
                      <div className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] font-mono-tabular text-slate-600 break-all max-h-16 overflow-y-auto">
                        {order.pixCopyPaste}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyPix}
                        className="min-h-[38px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 rounded-lg inline-flex items-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copied ? 'Copiado!' : 'Copiar Pix Copia e Cola'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {order.checkoutUrl && (
                  <a
                    href={order.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[46px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                  >
                    <span>Abrir fatura segura Asaas (Pix ou Cartão)</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}

                {error && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCheckPayment}
                  disabled={checking}
                  className="w-full min-h-[42px] px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  <span>
                    {checking ? 'Verificando confirmação...' : 'Verificar confirmação do pagamento'}
                  </span>
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
