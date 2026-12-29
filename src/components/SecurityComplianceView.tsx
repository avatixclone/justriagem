import React, { useState } from 'react';
import QRCode from 'qrcode';
import {
  CreditCard,
  Download,
  FileCheck2,
  History,
  KeyRound,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { AccessLogEntry, LawyerProfile, LegalCase, Office, PurchaseOrder } from '../types';
import { downloadConsentReceiptPdf, downloadPurchaseReceiptPdf } from '../utils/pdfExport';

interface SecurityComplianceViewProps {
  token: string;
  office: Office;
  user: LawyerProfile;
  isDemoMode: boolean;
  latestOrder: PurchaseOrder | null;
  officeMembers: LawyerProfile[];
  cases: LegalCase[];
  accessLogs: AccessLogEntry[];
  onTeamUpdated: (members: LawyerProfile[]) => void;
  onOpenUpgrade: () => void;
  onDemoReset: () => Promise<void>;
  onLogout: () => void;
}

export function SecurityComplianceView({
  token,
  office,
  user,
  isDemoMode,
  latestOrder,
  officeMembers,
  cases,
  accessLogs,
  onTeamUpdated,
  onOpenUpgrade,
  onDemoReset,
  onLogout,
}: SecurityComplianceViewProps) {
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberOab, setMemberOab] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'Titular' | 'Associado(a)'>('Associado(a)');
  const [memberPassword, setMemberPassword] = useState('');
  const [savingMember, setSavingMember] = useState(false);
  const [newMemberTotp, setNewMemberTotp] = useState<{
    name: string;
    email: string;
    secret: string;
    qrDataUrl: string;
  } | null>(null);

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isTitular = user.role === 'Titular';

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavingMember(true);
    try {
      const res = await fetch('/api/team/members', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: memberName,
          oab: memberOab,
          email: memberEmail,
          role: memberRole,
          password: memberPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível adicionar o membro.');
        return;
      }
      onTeamUpdated(data.officeMembers as LawyerProfile[]);
      if (data.otpauthUri && data.totpSecret) {
        const qrDataUrl = await QRCode.toDataURL(data.otpauthUri, { width: 160, margin: 1 }).catch(
          () => ''
        );
        setNewMemberTotp({
          name: memberName,
          email: memberEmail,
          secret: data.totpSecret,
          qrDataUrl,
        });
      }
      setMemberName('');
      setMemberOab('');
      setMemberEmail('');
      setMemberPassword('');
      setShowAddMember(false);
      setFeedback('Novo membro adicionado à equipe do escritório.');
      window.setTimeout(() => setFeedback(null), 3500);
    } catch {
      setError('Erro de conexão ao cadastrar usuário.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleToggleMemberRole = async (member: LawyerProfile) => {
    setError(null);
    const nextRole = member.role === 'Titular' ? 'Associado(a)' : 'Titular';
    try {
      const res = await fetch(`/api/team/members/${member.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível alterar a permissão.');
        return;
      }
      onTeamUpdated(data.officeMembers as LawyerProfile[]);
    } catch {
      setError('Erro de rede ao alterar permissão.');
    }
  };

  const handleToggleMemberActive = async (member: LawyerProfile) => {
    setError(null);
    try {
      const res = await fetch(`/api/team/members/${member.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ active: !member.active }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Não foi possível atualizar o usuário.');
        return;
      }
      onTeamUpdated(data.officeMembers as LawyerProfile[]);
    } catch {
      setError('Erro de rede ao atualizar usuário.');
    }
  };

  const handleExportCase = async (caseId: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/cases/${caseId}/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError('Falha ao exportar dados LGPD.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lgpd-${caseId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Erro ao baixar pacote JSON.');
    }
  };

  const handleConfirmReset = async () => {
    setResettingDemo(true);
    try {
      await onDemoReset();
      setShowResetConfirm(false);
    } finally {
      setResettingDemo(false);
    }
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Equipe, segurança e LGPD
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Controle de usuários do escritório, proteção de conta, documentos LGPD e registro de acessos.
          </p>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="min-h-[42px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 rounded-xl whitespace-nowrap self-start sm:self-auto"
        >
          Sair da conta
        </button>
      </div>

      {/* Plain-language Protection Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <KeyRound className="w-4 h-4 text-[#162947]" />
            <span>Verificação em duas etapas</span>
          </div>
          <div className="text-sm font-semibold text-emerald-700">Protegida para toda a equipe</div>
          <p className="text-xs text-slate-500">
            Conectado como {user.name} ({user.role}).
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Lock className="w-4 h-4 text-[#162947]" />
            <span>Sigilo dos relatos e arquivos</span>
          </div>
          <div className="text-sm font-semibold text-slate-900">Criptografia ativa</div>
          <p className="text-xs text-slate-500">
            Relatos, áudios transcritos e anexos trafegam e ficam guardados de forma cifrada.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <ShieldCheck className="w-4 h-4 text-[#162947]" />
            <span>Acesso exclusivo do escritório</span>
          </div>
          <div className="text-sm font-semibold text-slate-900 truncate">{office.name}</div>
          <p className="text-xs text-slate-500">
            Os dados deste escritório não são compartilhados com outros escritórios.
          </p>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {feedback}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Office License & Receipt Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CreditCard className="w-4 h-4 text-[#162947]" />
            <span>
              {office.status === 'ativo'
                ? 'Licença definitiva ativa (R$ 400, pagamento único)'
                : 'Demonstração gratuita (1 atendimento incluído)'}
            </span>
          </div>
          <p className="text-xs text-slate-600">
            {office.status === 'ativo'
              ? `Ativada para ${office.name}${office.receiptCode ? ` · Recibo ${office.receiptCode}` : ''}.`
              : 'Adquira a licença única de R$ 400,00 sem mensalidade mantendo todos os dados já cadastrados.'}
          </p>
        </div>

        {office.status === 'ativo' ? (
          <button
            type="button"
            onClick={() => downloadPurchaseReceiptPdf(office, latestOrder)}
            className="min-h-[42px] px-4 py-2 border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-800 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Recibo da compra (PDF)</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="min-h-[42px] px-4 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Comprar licença definitiva (R$ 400)</span>
          </button>
        )}
      </section>

      {newMemberTotp && (
        <section className="p-5 rounded-2xl bg-slate-50 border border-slate-300 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-bold text-slate-900">
              Configurar autenticador 2FA para {newMemberTotp.name} ({newMemberTotp.email})
            </div>
            <button
              type="button"
              onClick={() => setNewMemberTotp(null)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
            >
              Fechar
            </button>
          </div>
          <p className="text-xs text-slate-600">
            Peça ao profissional para escanear o QR Code abaixo no Google Authenticator ou Authy antes
            do primeiro login. Esta chave não será exibida novamente.
          </p>
          <div className="flex flex-col sm:flex-row items-center gap-4">
            {newMemberTotp.qrDataUrl && (
              <img
                src={newMemberTotp.qrDataUrl}
                alt="QR Code TOTP do novo membro"
                className="w-36 h-36 bg-white p-1.5 rounded-xl border border-slate-200"
              />
            )}
            <div className="text-xs text-slate-700 space-y-1">
              <div className="font-semibold">Chave manual TOTP:</div>
              <div className="font-mono-tabular bg-white px-3 py-2 rounded-lg border border-slate-200 break-all">
                {newMemberTotp.secret}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Office Team & Permissions Management (1-5 users) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#162947]" />
              <h2 className="text-base font-semibold text-slate-900">
                Usuários e permissões do escritório ({officeMembers.length} de 5)
              </h2>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Sócios titulares e associados visualizam os mesmos atendimentos do escritório, com registro individual no histórico de acessos. Apenas titulares gerenciam equipe e exclusões LGPD.
            </p>
          </div>
          {isTitular && officeMembers.length < 5 && (
            <button
              type="button"
              onClick={() => setShowAddMember(!showAddMember)}
              className="min-h-[40px] px-3.5 py-2 bg-[#162947] hover:bg-[#1E3A63] text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap self-start"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar profissional</span>
            </button>
          )}
        </div>

        {showAddMember && isTitular && (
          <form onSubmit={handleAddMember} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="text-xs font-semibold text-slate-900">Novo membro do escritório</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Nome completo (ex.: Dr. João Mendes)"
                className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                required
              />
              <input
                type="text"
                value={memberOab}
                onChange={(e) => setMemberOab(e.target.value)}
                placeholder="Registro OAB (opcional)"
                className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
              />
              <input
                type="email"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="E-mail de acesso"
                className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                required
              />
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as 'Titular' | 'Associado(a)')}
                className="min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
              >
                <option value="Associado(a)">Associado(a) — triagem, prazos e Pix</option>
                <option value="Titular">Titular — acesso completo + equipe e exclusões</option>
              </select>
              <input
                type="password"
                minLength={6}
                value={memberPassword}
                onChange={(e) => setMemberPassword(e.target.value)}
                placeholder="Senha inicial (mín. 6 caracteres)"
                className="sm:col-span-2 min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddMember(false)}
                className="min-h-[38px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingMember}
                className="min-h-[38px] px-4 py-1.5 bg-[#162947] text-white rounded-lg text-xs font-semibold"
              >
                {savingMember ? 'Salvando...' : 'Cadastrar usuário'}
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {officeMembers.map((member) => (
            <div
              key={member.id}
              className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">
                  {member.name}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({member.role} · {member.active ? 'Ativo' : 'Desativado'})
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {member.oab} · {member.email}
                </div>
              </div>

              {isTitular && member.id !== user.id && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleMemberRole(member)}
                    className="min-h-[36px] px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg"
                  >
                    Mudar para {member.role === 'Titular' ? 'Associado(a)' : 'Titular'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleMemberActive(member)}
                    className="min-h-[36px] px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg"
                  >
                    {member.active ? 'Desativar' : 'Reativar'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* LGPD Export & Consent Receipts */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Comprovantes de consentimento e exportação LGPD
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Baixe o comprovante do aceite LGPD em PDF ou exporte os dados estruturados do cliente em JSON.
          </p>
        </div>

        {cases.length === 0 ? (
          <p className="text-xs text-slate-500">Nenhum atendimento ativo neste escritório.</p>
        ) : (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {cases.map((c) => (
              <div key={c.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{c.clientName}</div>
                  <div className="text-xs text-slate-500">
                    Termo {c.consent.termVersion} · Aceite via {c.consent.channel} em{' '}
                    <span className="font-mono-tabular">
                      {new Date(c.consent.grantedAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadConsentReceiptPdf(office, c)}
                    className="min-h-[38px] px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>Comprovante PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCase(c.id)}
                    className="min-h-[38px] px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Dados JSON</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Clean Human-Readable Access Logs (NO IP, NO technical IDs) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Registro de acessos</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Quem acessou, quando e o que foi realizado nos atendimentos do escritório.
            </p>
          </div>
          <History className="w-5 h-5 text-slate-400 shrink-0" />
        </div>

        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {accessLogs.map((log) => (
            <div key={log.id} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="text-sm font-medium text-slate-900">
                  <strong>{log.userName}</strong> — {log.action}
                </div>
                <div className="text-xs text-slate-500">
                  Registro: {log.targetLabel}
                </div>
              </div>
              <div className="text-xs text-slate-500 font-mono-tabular whitespace-nowrap shrink-0">
                {new Date(log.timestamp).toLocaleString('pt-BR')}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Explicit Demo Reset Control (only shown in Demo Mode with confirmation warning) */}
      {isDemoMode && (
        <section className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-amber-950">
              Ambiente de demonstração — dados fictícios
            </div>
            <p className="text-xs text-amber-900 mt-0.5">
              Seus testes permanecem salvos mesmo ao sair e entrar novamente. Se quiser voltar ao estado inicial de demonstração, use o botão ao lado.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowResetConfirm(true)}
            className="min-h-[42px] px-4 py-2 bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar dados iniciais</span>
          </button>
        </section>
      )}

      {showResetConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Restaurar ambiente de demonstração?</h3>
            <p className="text-sm text-slate-600">
              Todos os atendimentos fictícios criados ou editados por você neste ambiente de teste serão apagados e substituídos pelos exemplos iniciais.
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[44px] px-4 py-2 border border-slate-300 text-slate-700 text-sm font-medium rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                disabled={resettingDemo}
                className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded-xl"
              >
                {resettingDemo ? 'Restaurando...' : 'Confirmar restauração'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
