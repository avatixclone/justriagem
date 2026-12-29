import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Loader2,
  Mic,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ADDON_PACKAGES,
  BASE_MONTHLY_AUDIO_MINUTES,
  BASE_MONTHLY_BACKUPS,
  DEMO_AUDIO_MINUTES,
  PRODUCT_PRICE_CENTS,
  type Office,
  type OfficeUsageSummary,
  type OrderType,
  type PurchaseOrder,
} from '../types';
import { formatCurrencyBRL } from '../utils/pix';
import { downloadPurchaseReceiptPdf } from '../utils/pdfExport';

interface PlanUsageViewProps {
  token: string;
  office: Office;
  usage: OfficeUsageSummary;
  orders: PurchaseOrder[];
  onOpenCheckout: (orderType: OrderType, reasonMessage?: string) => void;
  onBackupCompleted: () => void;
}

function formatDurationPt(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (secs === 0) return `${mins} min`;
  if (mins === 0) return `${secs}s`;
  return `${mins} min ${secs}s`;
}

function getOrderTypeLabel(order: PurchaseOrder): string {
  const type = order.orderType ?? 'license';
  if (type === 'license') return 'Licença definitiva (pagamento único)';
  return ADDON_PACKAGES[type]?.name ?? order.description ?? 'Pacote adicional';
}

export function PlanUsageView({
  token,
  office,
  usage,
  orders,
  onOpenCheckout,
  onBackupCompleted,
}: PlanUsageViewProps) {
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupMessage, setBackupMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const isDemo = office.status === 'demo';
  const audioPct =
    usage.audioIncludedSeconds > 0
      ? Math.min(100, Math.round((usage.audioMonthlyUsedSeconds / usage.audioIncludedSeconds) * 100))
      : 0;
  const backupPct =
    usage.backupsLimit > 0
      ? Math.min(100, Math.round((usage.backupsUsed / usage.backupsLimit) * 100))
      : 0;

  const licenseOrder =
    orders.find((o) => (!o.orderType || o.orderType === 'license') && o.status === 'pago') ?? null;

  const handleExportOfficeBackup = async () => {
    setExportingBackup(true);
    setBackupMessage(null);
    try {
      const res = await fetch('/api/office/backup/export', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setBackupMessage({
          type: 'err',
          text: data.error || 'Não foi possível gerar o backup do escritório.',
        });
        return;
      }
      const backupId = res.headers.get('X-Backup-Id') || `backup-${usage.usagePeriod}`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `justriagem-${backupId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setBackupMessage({
        type: 'ok',
        text: 'Backup completo do escritório exportado com sucesso (JSON isolado por escritório).',
      });
      onBackupCompleted();
    } catch {
      setBackupMessage({
        type: 'err',
        text: 'Falha de conexão ao gerar backup. Tente novamente.',
      });
    } finally {
      setExportingBackup(false);
    }
  };

  const handleSelectAddon = (type: Exclude<OrderType, 'license'>) => {
    if (isDemo) {
      onOpenCheckout(
        'license',
        'Adquira primeiro a licença definitiva (R$ 400, pagamento único) para liberar pacotes extras de áudio e expansão trimestral.'
      );
      return;
    }
    onOpenCheckout(type);
  };

  const pack60 = ADDON_PACKAGES.audio_pack_60;
  const pack180 = ADDON_PACKAGES.audio_pack_180;
  const quarterly = ADDON_PACKAGES.quarterly_plan;

  return (
    <div className="space-y-6 pb-8">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Plano e consumo</h1>
        <p className="mt-1 text-sm text-slate-600">
          Acompanhe o uso mensal de áudio e backups do escritório e contrate pacotes extras apenas
          quando precisar — sem mensalidade obrigatória.
        </p>
      </div>

      {/* Current License Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#162947]">
            {isDemo ? 'Modo demonstração gratuita' : 'Licença ativa do escritório'}
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {isDemo
              ? 'Demonstração gratuita (1 atendimento completo)'
              : 'Licença definitiva — R$ 400, pagamento único'}
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            {isDemo
              ? `Inclui ${DEMO_AUDIO_MINUTES} min de áudio para teste e 1 backup. Ao liberar a licença definitiva, seus dados continuam salvos com ${BASE_MONTHLY_AUDIO_MINUTES} min/mês de áudio, ${BASE_MONTHLY_BACKUPS} backups/mês e triagem por texto ilimitada.`
              : `Texto ilimitado · ${BASE_MONTHLY_AUDIO_MINUTES} min/mês de áudio e ${BASE_MONTHLY_BACKUPS} backups/mês incluídos.${
                  office.receiptCode ? ` Recibo: ${office.receiptCode}.` : ''
                }`}
          </p>
          {usage.maintenanceActive && usage.maintenanceExpiresAt && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 pt-1">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Manutenção & Expansão Trimestral ativa até{' '}
                {new Date(usage.maintenanceExpiresAt).toLocaleDateString('pt-BR')} (+120 min/mês de
                áudio e +4 backups/mês)
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!isDemo && (
            <button
              type="button"
              onClick={() => downloadPurchaseReceiptPdf(office, licenseOrder)}
              className="min-h-[42px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Baixar recibo (PDF)</span>
            </button>
          )}
          {isDemo && (
            <button
              type="button"
              onClick={() => onOpenCheckout('license')}
              className="min-h-[46px] px-5 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap"
            >
              Liberar licença — {formatCurrencyBRL(PRODUCT_PRICE_CENTS)}
            </button>
          )}
        </div>
      </section>

      {/* Monthly Quotas Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Audio Usage */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-[#162947]">
                <Mic className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Áudio transcrito no mês</h3>
                <div className="text-xs text-slate-500 font-mono-tabular">
                  Competência {usage.usagePeriod}
                </div>
              </div>
            </div>
            <div className="text-right font-mono-tabular">
              <div className="text-sm font-bold text-slate-900">
                {formatDurationPt(usage.audioMonthlyUsedSeconds)} /{' '}
                {Math.round(usage.audioIncludedSeconds / 60)} min
              </div>
              <div className="text-[11px] text-slate-500">
                {formatDurationPt(usage.audioMonthlyRemainingSeconds)} restante(s) do mês
              </div>
            </div>
          </div>

          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all rounded-full ${
                audioPct >= 100
                  ? 'bg-red-600'
                  : audioPct >= 80
                    ? 'bg-amber-500'
                    : 'bg-[#162947]'
              }`}
              style={{ width: `${audioPct}%` }}
            />
          </div>

          <div className="pt-1 space-y-1 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span>Saldo extra avulso (não expira):</span>
              <strong className="font-mono-tabular text-slate-900">
                {formatDurationPt(usage.audioExtraBalanceSeconds)}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Total disponível agora para áudio:</span>
              <strong className="font-mono-tabular text-emerald-700">
                {formatDurationPt(usage.audioTotalRemainingSeconds)}
              </strong>
            </div>
            <p className="text-[11px] text-slate-500 pt-1">
              O consumo da franquia mensal é descontado primeiro. A triagem por texto digitado ou
              colado permanece sempre ilimitada.
            </p>
          </div>
        </div>

        {/* Backup Usage */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 flex items-center justify-center text-[#162947]">
                  <DatabaseBackup className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Backups do escritório no mês</h3>
                  <div className="text-xs text-slate-500 font-mono-tabular">
                    Competência {usage.usagePeriod}
                  </div>
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <div className="text-sm font-bold text-slate-900">
                  {usage.backupsUsed} / {usage.backupsLimit} backup(s)
                </div>
                <div className="text-[11px] text-slate-500">
                  {usage.backupsRemaining} restante(s) no mês
                </div>
              </div>
            </div>

            <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all rounded-full ${
                  backupPct >= 100 ? 'bg-red-600' : 'bg-[#162947]'
                }`}
                style={{ width: `${backupPct}%` }}
              />
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Exporta um arquivo JSON contendo apenas os atendimentos, prazos, propostas,
              consentimentos e logs do seu escritório.
            </p>
          </div>

          <div className="space-y-2.5">
            {backupMessage && (
              <div
                className={`p-2.5 rounded-xl text-xs border ${
                  backupMessage.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                {backupMessage.text}
              </div>
            )}

            <button
              type="button"
              onClick={handleExportOfficeBackup}
              disabled={exportingBackup || usage.backupsRemaining <= 0}
              className="w-full min-h-[44px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {exportingBackup ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Gerando backup...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    {usage.backupsRemaining > 0
                      ? 'Gerar backup do escritório (JSON)'
                      : 'Limite mensal de backups atingido'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Optional Add-on Audio Packs */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Pacotes extras de áudio (avulsos, sem mensalidade)
          </h2>
          <p className="text-xs text-slate-600">
            Comprou e não usou tudo no mês? O saldo extra fica guardado na conta e não expira.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[pack60, pack180].map((pack) => (
            <div
              key={pack.id}
              className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#162947]">
                    <Package className="w-4 h-4" />
                    <span>Compra única avulsa</span>
                  </div>
                  <span className="text-lg font-extrabold font-mono-tabular text-slate-900">
                    {formatCurrencyBRL(pack.amountCents)}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{pack.name}</h3>
                <ul className="space-y-1.5 text-xs text-slate-600">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>
                      Soma +{pack.creditAudioMinutes} minutos no saldo extra de transcrição
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>Não expira na virada do mês e não cria cobrança recorrente</span>
                  </li>
                </ul>
              </div>

              <button
                type="button"
                onClick={() => handleSelectAddon(pack.id)}
                className="w-full min-h-[44px] px-4 py-2.5 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl transition-colors"
              >
                Comprar {pack.shortLabel} — {formatCurrencyBRL(pack.amountCents)}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Optional Quarterly Maintenance & Expansion */}
      <section className="bg-[#162947] text-white rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#B6E246]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Opcional · Sem renovação automática forçada</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold">
            {quarterly.name} — {formatCurrencyBRL(quarterly.amountCents)} / 3 meses
          </h2>
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
            Ideal para escritórios que recebem muitos áudios. Durante 90 dias, soma{' '}
            <strong>+{quarterly.extraMonthlyAudioMinutes} min/mês de áudio</strong> (total{' '}
            {BASE_MONTHLY_AUDIO_MINUTES + (quarterly.extraMonthlyAudioMinutes ?? 0)} min/mês) e{' '}
            <strong>+{quarterly.extraMonthlyBackups} backups/mês</strong> (total{' '}
            {BASE_MONTHLY_BACKUPS + (quarterly.extraMonthlyBackups ?? 0)} backups/mês), além de
            ajudar a cobrir a manutenção da IA.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleSelectAddon('quarterly_plan')}
          className="min-h-[48px] px-6 py-3 bg-[#B6E246] hover:bg-[#A6D338] text-[#162947] text-sm font-bold rounded-xl whitespace-nowrap self-start lg:self-auto"
        >
          {usage.maintenanceActive
            ? 'Estender +90 dias (R$ 50)'
            : 'Contratar trimestral (R$ 50)'}
        </button>
      </section>

      {/* Order History */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Histórico de pedidos e recibos</h2>
          <ShieldCheck className="w-4 h-4 text-slate-400" />
        </div>

        {orders.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhum pedido registrado para este escritório até o momento.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {orders.map((ord) => (
              <div
                key={ord.id}
                className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-slate-900">{getOrderTypeLabel(ord)}</div>
                  <div className="text-slate-500">
                    {new Date(ord.createdAt).toLocaleDateString('pt-BR')} · Status:{' '}
                    <strong
                      className={
                        ord.status === 'pago'
                          ? 'text-emerald-700'
                          : ord.status === 'pendente'
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }
                    >
                      {ord.status === 'pago'
                        ? 'Pago'
                        : ord.status === 'pendente'
                          ? 'Pendente'
                          : 'Falhou'}
                    </strong>
                    {ord.receiptCode ? ` · ${ord.receiptCode}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono-tabular font-bold text-slate-900">
                    {formatCurrencyBRL(ord.amountCents)}
                  </span>
                  {ord.status === 'pago' && (
                    <button
                      type="button"
                      onClick={() => downloadPurchaseReceiptPdf(office, ord)}
                      className="min-h-[34px] px-3 py-1 border border-slate-300 hover:bg-slate-50 text-slate-800 rounded-lg font-medium inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Recibo</span>
                    </button>
                  )}
                  {ord.status === 'pendente' && (
                    <button
                      type="button"
                      onClick={() => onOpenCheckout(ord.orderType ?? 'license')}
                      className="min-h-[34px] px-3 py-1 bg-[#162947] text-white rounded-lg font-medium inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Ver pagamento</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
