import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  DatabaseBackup,
  Download,
  History,
  LogOut,
  PlugZap,
  RefreshCw,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import type {
  AdminActionLog,
  AdminOfficeMetadata,
  BackupExportSummary,
  LawyerProfile,
  OfficeAccountStatus,
  PurchaseOrder,
} from '../types';
import { formatCurrencyBRL } from '../utils/pix';
import { AdminIntegrationsView } from './AdminIntegrationsView';
import { JusTriagemLogo } from './JusTriagemLogo';

interface AdminDashboardProps {
  token: string;
  adminUser: LawyerProfile;
  onLogout: () => void;
}

interface AdminMetrics {
  totalOffices: number;
  demoOffices: number;
  activeOffices: number;
  blockedOffices: number;
  convertedFromDemo: number;
  totalRevenueCents: number;
}

export function AdminDashboard({ token, adminUser, onLogout }: AdminDashboardProps) {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [offices, setOffices] = useState<AdminOfficeMetadata[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminActionLog[]>([]);
  const [backups, setBackups] = useState<BackupExportSummary[]>([]);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncText, setSyncText] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeSection, setActiveSection] = useState<'overview' | 'integrations'>('overview');

  // Status update modal
  const [targetOffice, setTargetOffice] = useState<AdminOfficeMetadata | null>(null);
  const [nextStatus, setNextStatus] = useState<OfficeAccountStatus>('ativo');
  const [reason, setReason] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const [res, bkpRes] = await Promise.all([
        fetch('/api/admin/overview', {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch('/api/admin/backups', {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível carregar os dados administrativos.');
        return;
      }
      setMetrics(data.metrics);
      setOffices(data.offices ?? []);
      setOrders(data.orders ?? []);
      setAdminLogs(data.adminLogs ?? []);
      if (bkpRes.ok) {
        const bkpData = await bkpRes.json();
        setBackups(bkpData.backups ?? []);
      }
      setSyncText(
        `Atualizado às ${new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
    } catch {
      setError('Falha de conexão — tente atualizar novamente.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleExportBackupNow = async () => {
    setError(null);
    setExportingBackup(true);
    try {
      const res = await fetch('/api/admin/backup/export', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setError(errData.error || 'Não foi possível gerar o backup agora.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `justriagem-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await loadOverview();
    } catch {
      setError('Erro de conexão ao exportar backup criptografado.');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleOpenStatusModal = (office: AdminOfficeMetadata, status: OfficeAccountStatus) => {
    setTargetOffice(office);
    setNextStatus(status);
    setReason('');
    setError(null);
  };

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetOffice) return;
    if (reason.trim().length < 5) {
      setError('Informe uma justificativa clara com no mínimo 5 caracteres.');
      return;
    }
    setSavingStatus(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/offices/${targetOffice.id}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: nextStatus, reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Falha ao atualizar status do escritório.');
        return;
      }
      setMetrics(data.metrics);
      setOffices(data.offices ?? []);
      setOrders(data.orders ?? []);
      setAdminLogs(data.adminLogs ?? []);
      setTargetOffice(null);
      setSyncText(
        `Salvo às ${new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
    } catch {
      setError('Não salvo — tente de novo.');
    } finally {
      setSavingStatus(false);
    }
  };

  const filteredOffices = offices.filter((o) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      o.name.toLowerCase().includes(q) ||
      o.ownerEmail.toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <JusTriagemLogo size={32} />
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#162947] truncate">
              JusTriagem · Administração AVATIX
            </div>
            <div className="text-xs text-slate-500 truncate">{adminUser.email}</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {syncText && (
            <span className="hidden sm:inline text-xs text-slate-500 font-mono-tabular">
              {syncText}
            </span>
          )}
          <button
            type="button"
            onClick={loadOverview}
            className="min-h-[38px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[38px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Admin Navigation Tabs */}
        <nav
          aria-label="Seções administrativas"
          className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
        >
          <button
            type="button"
            onClick={() => setActiveSection('overview')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
              activeSection === 'overview'
                ? 'border-[#162947] text-[#162947]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Visão geral
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('integrations')}
            className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
              activeSection === 'integrations'
                ? 'border-[#162947] text-[#162947]'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <PlugZap className="w-3.5 h-3.5" />
            <span>Integrações · Asaas / Avatix Pay</span>
          </button>
        </nav>

        {activeSection === 'integrations' ? (
          <AdminIntegrationsView token={token} />
        ) : (
          <>
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 text-xs text-slate-700 flex items-center gap-2.5">
          <Shield className="w-4 h-4 text-[#162947] shrink-0" />
          <span>
            <strong>Sigilo profissional preservado:</strong> este painel administrativo exibe apenas
            metadados de cadastro, status, cobrança e quantidade de atendimentos. Relatos, áudios e
            documentos dos clientes permanecem inacessíveis.
          </span>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {metrics && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Escritórios</div>
              <div className="mt-1 text-2xl font-bold font-mono-tabular text-slate-900">
                {metrics.totalOffices}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Em demo</div>
              <div className="mt-1 text-2xl font-bold font-mono-tabular text-amber-700">
                {metrics.demoOffices}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Ativos</div>
              <div className="mt-1 text-2xl font-bold font-mono-tabular text-emerald-700">
                {metrics.activeOffices}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Bloqueados</div>
              <div className="mt-1 text-2xl font-bold font-mono-tabular text-red-700">
                {metrics.blockedOffices}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Demos convertidas</div>
              <div className="mt-1 text-2xl font-bold font-mono-tabular text-[#162947]">
                {metrics.convertedFromDemo}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs text-slate-500">Receita confirmada</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-emerald-700">
                {formatCurrencyBRL(metrics.totalRevenueCents)}
              </div>
            </div>
          </div>
        )}

        {/* Offices Table */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#162947]" />
              <h2 className="text-base font-bold text-slate-900">
                Escritórios cadastrados ({filteredOffices.length})
              </h2>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar por nome, e-mail ou status..."
                className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          {loading ? (
            <div className="text-xs text-slate-500 py-6 text-center">Carregando escritórios...</div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-3.5 font-semibold">Escritório</th>
                    <th className="py-3 px-3.5 font-semibold">Status</th>
                    <th className="py-3 px-3.5 font-semibold">Cadastro</th>
                    <th className="py-3 px-3.5 font-semibold">Pagamento</th>
                    <th className="py-3 px-3.5 font-semibold">Último acesso</th>
                    <th className="py-3 px-3.5 font-semibold">Atendimentos</th>
                    <th className="py-3 px-3.5 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOffices.map((o) => (
                    <tr key={o.id} className="bg-white hover:bg-slate-50/70">
                      <td className="py-3 px-3.5">
                        <div className="font-semibold text-slate-900">{o.name}</div>
                        <div className="text-slate-500">{o.ownerEmail}</div>
                        {o.statusReason && (
                          <div className="text-[11px] text-slate-400 mt-0.5">{o.statusReason}</div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-semibold">
                        <span
                          className={
                            o.status === 'ativo'
                              ? 'text-emerald-700'
                              : o.status === 'bloqueado'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }
                        >
                          {o.status === 'ativo'
                            ? 'Ativo'
                            : o.status === 'bloqueado'
                              ? 'Bloqueado'
                              : 'Demo'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {new Date(o.createdAt).toLocaleDateString('pt-BR')}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {o.paymentStatus === 'pago'
                            ? 'Pago (R$ 400)'
                            : o.paymentStatus === 'pendente'
                              ? 'Pendente'
                              : o.paymentStatus === 'falhou'
                                ? 'Falhou'
                                : 'Sem cobrança'}
                        </div>
                        {o.receiptCode && (
                          <div className="text-[11px] font-mono-tabular text-slate-500">
                            {o.receiptCode}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3.5 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {new Date(o.lastAccessAt).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-3 px-3.5 font-mono-tabular font-semibold text-slate-900">
                        {o.casesCount}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap space-x-1.5">
                        {o.status !== 'ativo' && (
                          <button
                            type="button"
                            onClick={() => handleOpenStatusModal(o, 'ativo')}
                            className="px-2.5 py-1.5 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold rounded-lg inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Ativar</span>
                          </button>
                        )}
                        {o.status !== 'bloqueado' && (
                          <button
                            type="button"
                            onClick={() => handleOpenStatusModal(o, 'bloqueado')}
                            className="px-2.5 py-1.5 border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-semibold rounded-lg inline-flex items-center gap-1"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Bloquear</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Purchase Orders & Admin Action Log */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Cobranças Asaas (Licenças e Pacotes)
            </h2>
            {orders.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma cobrança Asaas gerada até o momento.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {orders.map((ord) => {
                  const typeLabel =
                    !ord.orderType || ord.orderType === 'license'
                      ? 'Licença R$ 400'
                      : ord.orderType === 'audio_pack_60'
                        ? '+60 min áudio'
                        : ord.orderType === 'audio_pack_180'
                          ? '+180 min áudio'
                          : 'Trimestral (90d)';
                  return (
                    <div key={ord.id} className="p-3.5 text-xs flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {ord.officeName}{' '}
                          <span className="font-normal text-slate-500">· {typeLabel}</span>
                        </div>
                        <div className="text-slate-500">
                          {ord.ownerEmail} ·{' '}
                          {ord.status === 'pago' ? `Recibo ${ord.receiptCode}` : ord.billingLifecycleState || ord.status}
                        </div>
                        {(ord.externalReference || ord.environment) && (
                          <div className="text-[11px] font-mono-tabular text-slate-400">
                            {ord.externalReference || ord.id}
                            {ord.environment
                              ? ` · ${ord.environment === 'production' ? 'Produção' : 'Sandbox'}`
                              : ''}
                          </div>
                        )}
                      </div>
                      <div className="text-right font-mono-tabular">
                        <div className="font-bold text-slate-900">
                          {formatCurrencyBRL(ord.amountCents)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(ord.createdAt).toLocaleDateString('pt-BR')}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Log administrativo</h2>
              <History className="w-4 h-4 text-slate-400" />
            </div>
            {adminLogs.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma ação manual registrada ainda.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-80 overflow-y-auto">
                {adminLogs.map((log) => (
                  <div key={log.id} className="p-3.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-slate-900">
                        {log.action}: {log.officeName}
                      </strong>
                      <span className="font-mono-tabular text-[11px] text-slate-500">
                        {new Date(log.timestamp).toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <div className="text-slate-600">Justificativa: {log.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Encrypted Backup & Export */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <DatabaseBackup className="w-4 h-4 text-[#162947]" />
                <h2 className="text-base font-bold text-slate-900">
                  Backup e exportação (relatos mantidos criptografados)
                </h2>
              </div>
              <p className="text-xs text-slate-600">
                Gera snapshot completo das coleções Firestore mantendo relatos e transcrições cifrados com AES-256-GCM. Endpoint para agendamento diário via Cloud Scheduler: <code className="font-mono-tabular text-slate-800">POST /api/internal/backup</code> (cabeçalho <code className="font-mono-tabular text-slate-800">x-backup-secret</code>).
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportBackupNow}
              disabled={exportingBackup}
              className="min-h-[42px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] disabled:opacity-60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingBackup ? 'Gerando...' : 'Gerar backup agora'}</span>
            </button>
          </div>

          {backups.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma exportação de backup registrada ainda.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.id} className="p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900 font-mono-tabular">{b.id}</div>
                    <div className="text-slate-500">
                      Disparado por {b.triggeredBy} · {b.counts.offices} escritório(s) · {b.counts.cases} atendimento(s) · {b.counts.accessLogs} log(s)
                    </div>
                  </div>
                  <div className="font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap">
                    {new Date(b.createdAt).toLocaleString('pt-BR')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
          </>
        )}
      </main>

      {/* Manual Status Justification Modal */}
      {targetOffice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleConfirmStatusChange}
            className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">
              {nextStatus === 'ativo' ? 'Ativar escritório manualmente' : 'Bloquear escritório'}
            </h3>
            <p className="text-xs text-slate-600">
              Escritório: <strong className="text-slate-900">{targetOffice.name}</strong> (
              {targetOffice.ownerEmail})
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Justificativa obrigatória (registrada no log) *
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Informe o motivo da alteração manual..."
                className="w-full p-3 text-sm border border-slate-300 rounded-xl"
                required
              />
            </div>

            {error && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setTargetOffice(null)}
                className="min-h-[42px] px-4 py-2 border border-slate-300 rounded-xl text-xs font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingStatus || reason.trim().length < 5}
                className={`min-h-[42px] px-4 py-2 text-white rounded-xl text-xs font-semibold ${
                  nextStatus === 'bloqueado'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#162947] hover:bg-[#1E3A63]'
                }`}
              >
                {savingStatus ? 'Salvando...' : 'Confirmar alteração'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
